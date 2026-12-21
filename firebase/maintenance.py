"""Run with trusted Google Cloud credentials. Defaults to a dry run."""

import argparse
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path

EXPORT_PATHS = {
    "hr": {"employees", "employeeCompensation", "leaveRequests", "workLogs", "workDayTotals", "overtimeRequests"},
    "finance": {
        "jobs", "jobSettings", "jobNames", "financeProjects", "financeEntries", "financeExpenses",
        "outsourceContracts", "clientCatalog", "partnerCatalog",
        "companyNameClaims/clientCatalog/names", "companyNameClaims/partnerCatalog/names",
    },
}


def migrate_company_tasks(db, apply):
    count = 0
    for task in db.collection("tasks").stream():
        if "personal" in task.to_dict():
            continue
        if apply:
            task.reference.update({"personal": False}, option=db.write_option(last_update_time=task.update_time))
        count += 1
    return count


def migrate_task_board_access(db, apply):
    from google.cloud.firestore_v1.base_query import FieldFilter

    count = 0
    for board in db.collection("taskBoards").stream():
        fields = board.to_dict()
        updates = {key: value for key, value in {"visibility": "public", "memberUids": []}.items() if key not in fields}
        if updates:
            if apply:
                board.reference.update(updates, option=db.write_option(last_update_time=board.update_time))
            count += 1
    for task in db.collection("tasks").stream():
        if "boardId" not in task.to_dict():
            if apply:
                task.reference.update({"boardId": None}, option=db.write_option(last_update_time=task.update_time))
            count += 1

    notifications = db.collection("notifications").where(filter=FieldFilter("entityType", "==", "task"))
    for notice in notifications.stream():
        fields = notice.to_dict()
        if fields.get("type") not in {"task", "mention"}:
            continue
        task_id = fields.get("entityId")
        if not isinstance(task_id, str) or not task_id or "/" in task_id:
            continue
        task = db.document("tasks", task_id).get().to_dict()
        if task and not task.get("boardId"):
            continue
        safe = {
            "title": "New task assigned" if fields["type"] == "task" else "You were mentioned",
            "message": "Mở Mighty-Tasks để xem chi tiết.",
        }
        if any(fields.get(key) != value for key, value in safe.items()):
            if apply:
                notice.reference.update(safe, option=db.write_option(last_update_time=notice.update_time))
            count += 1
    return count


def purge_private_tasks(db, apply):
    from google.cloud.firestore_v1.base_query import FieldFilter

    cutoff = datetime.now(timezone.utc) - timedelta(days=90)
    archived = db.collection("users").where(filter=FieldFilter("accessStatus", "==", "archived"))
    task_archive = db.collection("deletedRecords/tasks/records")
    comment_archive = db.collection("deletedRecords/task_comments/records")
    count = 0
    for account in archived.stream():
        data = account.to_dict()
        archived_at = data.get("archivedAt") or data.get("updatedAt")
        if not isinstance(archived_at, datetime) or archived_at.tzinfo is None or archived_at > cutoff:
            continue
        own_tasks = db.collection("tasks").where(filter=FieldFilter("reporterUid", "==", account.id))
        own_archives = task_archive.where(filter=FieldFilter("data.reporterUid", "==", account.id))
        task_ids = {task.id for task in own_tasks.stream() if task.to_dict().get("personal") is True}
        task_ids.update(task.id for task in own_archives.stream() if task.get("data").get("personal") is True)
        for task_id in task_ids:
            if apply:
                for comments, field in ((db.collection("task_comments"), "taskId"), (comment_archive, "data.taskId")):
                    for comment in comments.where(filter=FieldFilter(field, "==", task_id)).stream():
                        comment.reference.delete()
                batch = db.batch()
                batch.delete(db.document("tasks", task_id))
                batch.delete(task_archive.document(task_id))
                batch.delete(db.document("taskScoreAwards", task_id))
                batch.commit()
            count += 1
    return count


def import_export(session, project, filename, apply, overwrite):
    payload = json.loads(filename.read_text(encoding="utf-8"))
    expected = EXPORT_PATHS.get(payload.get("workspace"))
    groups = payload["collections"]
    if payload.get("version") != 1 or expected is None or len(groups) != len(expected) or {
        group["path"] for group in groups
    } != expected:
        raise ValueError("Unexpected export format or collection list.")

    database = f"projects/{project}/databases/(default)"
    writes = []
    seen = set()
    for group in groups:
        for record in group["documents"]:
            record_id = record["id"]
            fields = record["fields"]
            name = f"{database}/documents/{group['path']}/{record_id}"
            if not isinstance(record_id, str) or not record_id or "/" in record_id or name in seen or not isinstance(fields, dict):
                raise ValueError("Invalid or duplicate document.")
            seen.add(name)
            write = {"update": {"name": name, "fields": fields}}
            if not overwrite:
                write["currentDocument"] = {"exists": False}
            writes.append(write)

    if apply and writes:
        endpoint = f"https://firestore.googleapis.com/v1/{database}/documents:commit"
        for offset in range(0, len(writes), 200):
            batch = writes[offset:offset + 200]
            response = session.post(endpoint, json={"writes": batch}, timeout=120)
            try:
                response.raise_for_status()
            except Exception as error:
                raise RuntimeError(
                    f"Import stopped at batch starting after {offset} confirmed documents. "
                    "Check the target before retrying."
                ) from error
            print(f"Confirmed {offset + len(batch)}/{len(writes)} writes")
    return len(writes)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    operations = {"migrate-company-tasks": migrate_company_tasks, "migrate-task-board-access": migrate_task_board_access,
                  "purge-private-tasks": purge_private_tasks}
    parser.add_argument("action", choices=[*operations, "import-json"])
    parser.add_argument("--project", required=True)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--file", type=Path)
    parser.add_argument("--overwrite", action="store_true")
    args = parser.parse_args()

    if args.action == "import-json":
        if args.file is None:
            parser.error("--file is required for import-json")
        session = None
        if args.apply:
            import google.auth
            from google.auth.transport.requests import AuthorizedSession

            credentials, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/datastore"])
            session = AuthorizedSession(credentials)
        count = import_export(session, args.project, args.file, args.apply, args.overwrite)
    else:
        from google.cloud import firestore

        db = firestore.Client(project=args.project)
        count = operations[args.action](db, args.apply)
    print(f"{'Applied' if args.apply else 'Dry run'} on {args.project}: {count} records")


if __name__ == "__main__":
    main()
