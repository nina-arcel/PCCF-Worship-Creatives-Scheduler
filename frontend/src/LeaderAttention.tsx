import { formatDate, serviceTitle, useLoad } from "./lib";

type Attention = {
  id: string; kind: "needs_replacement" | "to_confirm"; date: string; service_name: string;
  session: "AM" | "PM" | null; position_name: string; member_name: string;
};

/** Tells leaders about slots that opened up and members waiting for them. */
export default function LeaderAttention({ onOpen }: { onOpen: () => void }) {
  const { data } = useLoad<Attention[]>("/assignments/attention");
  if (!data || data.length === 0) return null;
  return (
    <section className="panel attention">
      <h2>Needs a leader</h2>
      <ul className="plain-list">
        {data.map((item) => (
          <li key={item.id}>
            <strong>{formatDate(item.date)} · {serviceTitle({ name: item.service_name, session: item.session })}:</strong>{" "}
            {item.kind === "needs_replacement"
              ? `${item.member_name} can't serve as ${item.position_name}`
              : `${item.member_name} can take ${item.position_name}, waiting for you to confirm`}
          </li>
        ))}
      </ul>
      <button type="button" className="primary-button" onClick={onOpen}>Open Schedule Builder</button>
    </section>
  );
}
