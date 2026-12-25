import { useMemo } from "react";

export type PositionOption = { id: string; name: string; ministries: { id: string; name: string } | null };

export function groupByMinistry<T extends { ministries: { id: string; name: string } | null }>(items: T[]) {
  return items.reduce<Record<string, { name: string; items: T[] }>>((groups, item) => {
    const id = item.ministries?.id ?? "unassigned";
    const name = item.ministries?.name ?? "Other";
    groups[id] ??= { name, items: [] };
    groups[id].items.push(item);
    return groups;
  }, {});
}

/** Checkboxes for every position, grouped by ministry. */
export default function PositionPicker({ positions, selected, onChange }: {
  positions: PositionOption[]; selected: string[]; onChange: (selected: string[]) => void;
}) {
  const ministries = useMemo(() => groupByMinistry(positions), [positions]);
  return (
    <>
      {Object.entries(ministries).map(([ministryId, ministry]) => (
        <div className="position-group" key={ministryId}>
          <h3>{ministry.name}</h3>
          {ministry.items.map((position) => (
            <div className="position-choice" key={position.id}>
              <label>
                <input
                  type="checkbox"
                  checked={selected.includes(position.id)}
                  onChange={(event) => onChange(event.target.checked
                    ? [...selected, position.id]
                    : selected.filter((id) => id !== position.id))}
                />
                {position.name}
              </label>
            </div>
          ))}
        </div>
      ))}
    </>
  );
}
