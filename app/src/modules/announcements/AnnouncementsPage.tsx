import { SearchInput } from "../../core/components/SearchInput";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useAuth } from "../../core/hooks/useAuth";
import type { AnnouncementRecord } from "../../core/types/domain";
import { canPublishAnnouncements } from "../../core/services/permissions";
import {
  createAnnouncement,
  deleteAnnouncement,
  subscribeAnnouncements,
  updateAnnouncement
} from "../../core/services/repositories/announcements.repository";
import { createNotification } from "../../core/services/repositories/notifications.repository";

export function AnnouncementsPage() {
  const { user } = useAuth();
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);

  const filteredAnnouncements = useMemo(() => {
    const keyword = searchTerm.trim().toLowerCase();
    return announcements.filter((item) => {
      if (keyword.length === 0) {
        return true;
      }
      return item.title.toLowerCase().includes(keyword) || item.body.toLowerCase().includes(keyword);
    });
  }, [announcements, searchTerm]);

  const allowPublish = useMemo(() => {
    return user ? canPublishAnnouncements(user.role) : false;
  }, [user]);

  useEffect(() => {
    const unsubscribe = subscribeAnnouncements(
      (records) => {
        setAnnouncements(records);
        setLoading(false);
      },
      (err) => {
        console.error(err);
        setError("Could not load announcements.");
        setLoading(false);
      }
    );

    return unsubscribe;
  }, []);

  async function onPublish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !allowPublish) {
      return;
    }

    setError(null);

    try {
      const id = await createAnnouncement({
        title: title.trim(),
        body: body.trim(),
        audienceRoles: ["admin", "manager", "hr", "staff"],
        publishedBy: user.uid
      });

      await createNotification({
        recipientUid: user.uid,
        type: "announcement",
        title: "Announcement published",
        message: title.trim(),
        entityType: "announcement",
        entityId: id
      });

      setTitle("");
      setBody("");
    } catch (err) {
      console.error(err);
      setError("Failed to publish announcement.");
    }
  }

  async function onDeleteAnnouncement(id: string) {
    try {
      await deleteAnnouncement(id);
    } catch (err) {
      console.error(err);
      setError("Failed to delete announcement.");
    }
  }

  async function onSaveEdit(id: string) {
    try {
      await updateAnnouncement(id, title.trim(), body.trim());
      setEditingId(null);
      setTitle("");
      setBody("");
    } catch (err) {
      console.error(err);
      setError("Failed to update announcement.");
    }
  }

  return (
    <div className="stack-gap">
      <div className="panel">
        <h2>Announcements</h2>
        {allowPublish ? (
          <form className="form-grid" onSubmit={onPublish}>
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Title"
              required
            />
            <textarea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder="Message"
              rows={4}
              required
            />
            <button type="submit" className="primary-btn">
              Publish announcement
            </button>
          </form>
        ) : (
          <p className="muted">Your role can read announcements only.</p>
        )}
      </div>

      <div className="panel">
        <h3>Feed ({announcements.length})</h3>
        <SearchInput
          value={searchTerm}
          onChange={(event) => setSearchTerm(event.target.value)}
          placeholder="Search announcements"
        />
        {loading && <p>Loading announcements...</p>}
        {error && <p className="error-text">{error}</p>}
        {!loading && filteredAnnouncements.length === 0 ? <p>No announcements found.</p> : null}
        <div className="list-grid">
          {filteredAnnouncements.map((announcement) => (
            <article key={announcement.id} className="list-item">
              {editingId === announcement.id ? (
                <div className="form-grid">
                  <input value={title} onChange={(event) => setTitle(event.target.value)} />
                  <textarea value={body} onChange={(event) => setBody(event.target.value)} rows={4} />
                </div>
              ) : (
                <>
                  <h4>{announcement.title}</h4>
                  <p>{announcement.body}</p>
                </>
              )}
              <p className="muted">Published by {announcement.publishedBy}</p>
              {allowPublish ? (
                <div className="inline-actions">
                  {editingId === announcement.id ? (
                    <button
                      type="button"
                      className="primary-btn"
                      onClick={() => void onSaveEdit(announcement.id)}
                    >
                      Save
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="ghost-btn"
                      onClick={() => {
                        setEditingId(announcement.id);
                        setTitle(announcement.title);
                        setBody(announcement.body);
                      }}
                    >
                      Edit
                    </button>
                  )}
                  <button
                    type="button"
                    className="danger-btn"
                    onClick={() => void onDeleteAnnouncement(announcement.id)}
                  >
                    Delete
                  </button>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
