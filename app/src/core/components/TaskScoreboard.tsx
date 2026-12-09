import { useEffect, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "../../firebase/config";
import { UiText } from "./UiText";

interface Award {
  uid: string;
  displayName: string;
  points: number;
}

export function rankTaskScores(awards: Award[]) {
  const members = new Map<string, { uid: string; name: string; points: number; count: number }>();
  for (const award of awards) {
    const member = members.get(award.uid) ?? { uid: award.uid, name: award.displayName, points: 0, count: 0 };
    member.points += award.points;
    member.count++;
    members.set(award.uid, member);
  }
  const sorted = [...members.values()].sort((a, b) => b.points - a.points || a.name.localeCompare(b.name, "vi"));
  let rank = 0;
  return sorted.map((member, index) => {
    if (index === 0 || member.points !== sorted[index - 1].points) rank = index + 1;
    return { ...member, rank };
  });
}

export function TaskScoreboard({ uid }: { uid?: string }) {
  const [awards, setAwards] = useState<Award[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const collectionRef = collection(db, "taskScoreAwards");
    const source = uid ? query(collectionRef, where("uid", "==", uid)) : collectionRef;
    return onSnapshot(source, (snapshot) => {
      setAwards(snapshot.docs.map((record) => record.data() as Award));
      setFailed(false);
    }, () => setFailed(true));
  }, [uid]);

  const rankings = rankTaskScores(awards ?? []);
  const member = rankings[0];
  return <section className="panel stack-gap">
    <h3><UiText id={uid ? "My task points" : "Team member ranking"} /></h3>
    {failed ? <p role="alert">Không tải được điểm task.</p> : awards === null ? <p role="status">Đang tải điểm…</p> : uid ? (
      <dl className="ms-leave-summary">
        <div><dt><UiText id="Points" /></dt><dd>{member?.points ?? 0}</dd></div>
        <div><dt><UiText id="Approved tasks" /></dt><dd>{member?.count ?? 0}</dd></div>
      </dl>
    ) : rankings.length ? <div className="hr-scroll"><table className="hr-table">
      <thead><tr>
        <th scope="col"><UiText id="Rank" /></th><th scope="col"><UiText id="Member" /></th>
        <th scope="col"><UiText id="Points" /></th><th scope="col"><UiText id="Approved tasks" /></th>
      </tr></thead>
      <tbody>{rankings.map((row) => <tr key={row.uid}>
        <td>{row.rank}</td><th scope="row">{row.name}</th><td>{row.points}</td><td>{row.count}</td>
      </tr>)}</tbody>
    </table></div> : <p className="muted"><UiText id="No approved scores yet" /></p>}
  </section>;
}