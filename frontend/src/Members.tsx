import axios from "axios";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { api } from "./api";

type Role = "member" | "leader";
type GroupLabel = "youth_band" | "jam";
type PositionLevel = "regular" | "trainee" | "mentor";

type Position = {
  id: string;
  name: string;
  ministry_id: string;
  ministries: { id: string; name: string } | null;
};

type MemberPosition = {
  position_id: string;
  level: PositionLevel;
  positions: {
    id: string;
    name: string;
    ministries: { id: string; name: string } | null;
  } | null;
};

type Member = {
  id: string;
  full_name: string;
  email: string;
  access_role: Role;
  is_coordinator: boolean;
  group_label: GroupLabel | null;
  has_signed_in: boolean;
  member_positions: MemberPosition[];
};

type MemberFormValues = {
  full_name: string;
  email?: string;
  access_role: Role;
  group_label: GroupLabel | "";
  positions: { position_id: string; level: PositionLevel }[];
};

type Props = { currentUserId: string };

const levels: PositionLevel[] = ["regular", "trainee", "mentor"];
const groupLabels: { value: GroupLabel | ""; label: string }[] = [
  { value: "", label: "None" },
  { value: "youth_band", label: "Youth Band" },
  { value: "jam", label: "JAM" },
];

function apiError(error: unknown) {
  if (axios.isAxiosError<{ error?: string }>(error)) {
    return error.response?.data?.error || "The request could not be completed. Try again.";
  }
  return "The request could not be completed. Try again.";
}

function memberPositions(member: Member) {
  return member.member_positions
    .map(({ level, positions: position }) => position ? { ...position, level } : null)
    .filter((position): position is NonNullable<typeof position> => position !== null)
    .sort((left, right) =>
      (left.ministries?.name ?? "").localeCompare(right.ministries?.name ?? "") ||
      left.name.localeCompare(right.name),
    );
}

function groupByMinistry<T extends { ministries: { id: string; name: string } | null }>(items: T[]) {
  return items.reduce<Record<string, { name: string; items: T[] }>>((groups, item) => {
    const id = item.ministries?.id ?? "unassigned";
    const name = item.ministries?.name ?? "Other";
    groups[id] ??= { name, items: [] };
    groups[id].items.push(item);
    return groups;
  }, {});
}

function MemberForm({
  positions,
  initialMember,
  currentUserId,
  onSubmit,
  onCancel,
}: {
  positions: Position[];
  initialMember?: Member;
  currentUserId: string;
  onSubmit: (values: MemberFormValues) => Promise<void>;
  onCancel?: () => void;
}) {
  const [fullName, setFullName] = useState(initialMember?.full_name ?? "");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>(initialMember?.access_role ?? "member");
  const [groupLabel, setGroupLabel] = useState<GroupLabel | "">(initialMember?.group_label ?? "");
  const [selected, setSelected] = useState<Record<string, PositionLevel>>(() =>
    Object.fromEntries((initialMember?.member_positions ?? []).map(({ position_id, level }) => [position_id, level])),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const coordinatorRoleLocked = Boolean(initialMember?.is_coordinator);
  const ownRoleLocked = Boolean(initialMember && initialMember.id === currentUserId);
  const ministries = useMemo(() => groupByMinistry(positions), [positions]);

  function togglePosition(positionId: string, checked: boolean) {
    setSelected((current) => {
      const next = { ...current };
      if (checked) next[positionId] = "regular";
      else delete next[positionId];
      return next;
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onSubmit({
        full_name: fullName.trim(),
        ...(initialMember ? {} : { email: email.trim() }),
        access_role: role,
        group_label: groupLabel,
        positions: Object.entries(selected).map(([position_id, level]) => ({ position_id, level })),
      });
    } catch (submitError) {
      setError(apiError(submitError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="member-form" onSubmit={submit}>
      <div className="member-form-heading">
        <div>
          <p className="eyebrow">{initialMember ? "MEMBER DETAILS" : "NEW TEAM MEMBER"}</p>
          <h2>{initialMember ? `Edit ${initialMember.full_name}` : "Invite a member"}</h2>
        </div>
        {onCancel && <button className="text-button" type="button" onClick={onCancel}>Cancel</button>}
      </div>
      {!initialMember && (
        <>
          <label htmlFor="invite-name">Full name</label>
          <input id="invite-name" value={fullName} onChange={(event) => setFullName(event.target.value)} required maxLength={120} />
          <label htmlFor="invite-email">Email</label>
          <input id="invite-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </>
      )}
      {initialMember && (
        <>
          <label htmlFor="edit-name">Full name</label>
          <input id="edit-name" value={fullName} onChange={(event) => setFullName(event.target.value)} required maxLength={120} />
          <p className="member-email">{initialMember.email}</p>
        </>
      )}
      <label htmlFor={initialMember ? "edit-group" : "invite-group"}>Group label</label>
      <select id={initialMember ? "edit-group" : "invite-group"} value={groupLabel} onChange={(event) => setGroupLabel(event.target.value as GroupLabel | "")}>
        {groupLabels.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
      </select>
      <fieldset className="role-fieldset">
        <legend>Access role</legend>
        {(coordinatorRoleLocked || ownRoleLocked) ? (
          <>
            <p>{coordinatorRoleLocked
              ? "The coordinator must remain a leader."
              : "You cannot change your own access role."}</p>
            <span className="role-pill">{initialMember?.access_role === "leader" ? "Leader" : "Member"}</span>
          </>
        ) : (
          <select aria-label="Access role" value={role} onChange={(event) => setRole(event.target.value as Role)}>
            <option value="member">Member</option>
            <option value="leader">Leader</option>
          </select>
        )}
      </fieldset>
      {initialMember && (
        <fieldset className="position-fieldset">
          <legend>Positions and levels</legend>
          {Object.entries(ministries).map(([ministryId, ministry]) => (
            <div className="position-group" key={ministryId}>
              <h3>{ministry.name}</h3>
              {ministry.items.map((position) => (
                <div className="position-choice" key={position.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={Boolean(selected[position.id])}
                      onChange={(event) => togglePosition(position.id, event.target.checked)}
                    />
                    {position.name}
                  </label>
                  {selected[position.id] && (
                    <select
                      aria-label={`${position.name} level`}
                      value={selected[position.id]}
                      onChange={(event) => setSelected((current) => ({
                        ...current,
                        [position.id]: event.target.value as PositionLevel,
                      }))}
                    >
                      {levels.map((level) => <option key={level} value={level}>{level[0].toUpperCase() + level.slice(1)}</option>)}
                    </select>
                  )}
                </div>
              ))}
            </div>
          ))}
        </fieldset>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="member-form-actions">
        <button type="submit" disabled={saving}>{saving ? "Saving…" : initialMember ? "Save changes" : "Send invitation"}</button>
        {onCancel && <button className="secondary-button" type="button" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

function PositionsList({ member }: { member: Member }) {
  const grouped = groupByMinistry(memberPositions(member));
  if (Object.keys(grouped).length === 0) return <span className="muted">None</span>;
  return (
    <div className="member-positions">
      {Object.values(grouped).map(({ name, items }) => (
        <div key={name}>
          <strong>{name}:</strong>{" "}
          {items.map(({ name: positionName, level }) => `${positionName} (${level})`).join(", ")}
        </div>
      ))}
    </div>
  );
}

export default function Members({ currentUserId }: Props) {
  const [members, setMembers] = useState<Member[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [success, setSuccess] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [search, setSearch] = useState("");
  const [ministryFilter, setMinistryFilter] = useState("");
  const [positionFilter, setPositionFilter] = useState("");
  const [groupFilter, setGroupFilter] = useState("all");
  const [resendingId, setResendingId] = useState("");

  async function loadData(showError = true) {
    setLoading(true);
    setLoadError("");
    try {
      const [memberResponse, positionResponse] = await Promise.all([
        api.get<Member[]>("/members"),
        api.get<Position[]>("/positions"),
      ]);
      setMembers(memberResponse.data);
      setPositions(positionResponse.data);
      return true;
    } catch (error) {
      if (showError) setLoadError(apiError(error));
      return false;
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  const ministries = useMemo(() => {
    const unique = new Map<string, string>();
    positions.forEach((position) => {
      if (position.ministries) unique.set(position.ministries.id, position.ministries.name);
    });
    return [...unique.entries()].sort((left, right) => left[1].localeCompare(right[1]));
  }, [positions]);

  const filteredPositions = useMemo(
    () => positions.filter((position) => !ministryFilter || position.ministry_id === ministryFilter),
    [positions, ministryFilter],
  );

  const filteredMembers = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return members.filter((member) => {
      const matchesText = !query ||
        member.full_name.toLocaleLowerCase().includes(query) ||
        member.email.toLocaleLowerCase().includes(query);
      const selectedPositions = member.member_positions;
      const matchesPosition = !positionFilter ||
        selectedPositions.some(({ position_id }) => position_id === positionFilter);
      const matchesMinistry = !ministryFilter ||
        selectedPositions.some(({ positions: position }) => position?.ministries?.id === ministryFilter);
      const matchesGroup = groupFilter === "all" ||
        (groupFilter === "none" ? member.group_label === null : member.group_label === groupFilter);
      return matchesText && matchesPosition && matchesMinistry && matchesGroup;
    });
  }, [members, search, ministryFilter, positionFilter, groupFilter]);

  async function invite(values: MemberFormValues) {
    const { data } = await api.post<{ invitation_sent: boolean }>("/members", values);
    setInviteOpen(false);
    const refreshed = await loadData(false);
    setSuccess(data.invitation_sent
      ? refreshed
        ? `Invitation sent to ${values.email}.`
        : `Invitation sent to ${values.email}, but the member list could not refresh. Reload the page to see the new member.`
      : refreshed
        ? `The previous invitation to ${values.email} is still valid. Member details have been saved.`
        : `Member details were saved for ${values.email}, but the member list could not refresh. Reload the page to see the member.`);
  }

  async function updateMember(member: Member, values: MemberFormValues) {
    await api.put(`/members/${member.id}`, values);
    setSuccess(`${values.full_name}’s details were updated.`);
    setEditingMember(null);
    await loadData();
  }

  async function resendInvite(member: Member) {
    setResendingId(member.id);
    setSuccess("");
    setLoadError("");
    try {
      await api.post(`/members/${member.id}/resend-invite`);
      setSuccess(`Invitation resent to ${member.email}.`);
    } catch (error) {
      setLoadError(apiError(error));
    } finally {
      setResendingId("");
    }
  }

  return (
    <section className="members-screen">
      <div className="members-heading">
        <div>
          <p className="eyebrow">LEADER SPACE</p>
          <h1>Members</h1>
          <p className="muted">Manage team accounts, serving positions and roles.</p>
        </div>
        <button className="primary-button" onClick={() => {
          setInviteOpen((open) => !open);
          setEditingMember(null);
          setSuccess("");
        }}>
          {inviteOpen ? "Close invitation form" : "Invite member"}
        </button>
      </div>
      {success && <p className="success-message" role="status">{success}</p>}
      {loadError && <p className="error" role="alert">{loadError}</p>}
      {inviteOpen && <MemberForm positions={positions} currentUserId={currentUserId} onSubmit={invite} onCancel={() => setInviteOpen(false)} />}
      {editingMember && (
        <MemberForm
          key={editingMember.id}
          positions={positions}
          initialMember={editingMember}
          currentUserId={currentUserId}
          onSubmit={(values) => updateMember(editingMember, values)}
          onCancel={() => setEditingMember(null)}
        />
      )}
      <div className="member-filters">
        <label>
          Search members
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or email" />
        </label>
        <label>
          Ministry
          <select value={ministryFilter} onChange={(event) => {
            setMinistryFilter(event.target.value);
            setPositionFilter("");
          }}>
            <option value="">All ministries</option>
            {ministries.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label>
          Position
          <select value={positionFilter} onChange={(event) => setPositionFilter(event.target.value)}>
            <option value="">All positions</option>
            {filteredPositions.map((position) => <option key={position.id} value={position.id}>{position.name}</option>)}
          </select>
        </label>
        <label>
          Group label
          <select value={groupFilter} onChange={(event) => setGroupFilter(event.target.value)}>
            <option value="all">All groups</option>
            {groupLabels.map(({ value, label }) => (
              <option key={value || "none"} value={value || "none"}>{label}</option>
            ))}
          </select>
        </label>
      </div>
      {loading ? <p role="status">Loading members…</p> : filteredMembers.length === 0 ? (
        <div className="members-empty">
          <h2>{members.length ? "No members match these filters" : "No members yet"}</h2>
          <p>{members.length ? "Try changing your search or filters." : "Invite your first team member to get started."}</p>
        </div>
      ) : (
        <>
          <div className="members-table-wrap">
            <table className="members-table">
              <thead>
                <tr><th scope="col">Member</th><th scope="col">Role</th><th scope="col">Group</th><th scope="col">Positions</th><th scope="col">Actions</th></tr>
              </thead>
              <tbody>
                {filteredMembers.map((member) => (
                  <tr key={member.id}>
                    <th scope="row">
                      <span className="member-name">{member.full_name}</span>
                      <span className="member-email">{member.email}</span>
                      {!member.has_signed_in && <span className="invite-status">Invitation pending</span>}
                    </th>
                    <td>
                      <span className="role-pill">{member.access_role === "leader" ? "Leader" : "Member"}</span>
                      {member.is_coordinator && <span className="coordinator-badge">Coordinator</span>}
                    </td>
                    <td>{groupLabels.find(({ value }) => value === member.group_label)?.label ?? "None"}</td>
                    <td><PositionsList member={member} /></td>
                    <td className="member-actions">
                      <button className="text-button" onClick={() => {
                        setEditingMember(member);
                        setInviteOpen(false);
                        setSuccess("");
                      }}>Edit</button>
                      {!member.has_signed_in && (
                        <button className="text-button" disabled={resendingId === member.id} onClick={() => void resendInvite(member)}>
                          {resendingId === member.id ? "Sending…" : "Resend invite"}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="member-cards">
            {filteredMembers.map((member) => (
              <article className="member-card" key={member.id}>
                <div className="member-card-heading">
                  <div>
                    <h2>{member.full_name}</h2>
                    <p className="member-email">{member.email}</p>
                  </div>
                  {member.is_coordinator && <span className="coordinator-badge">Coordinator</span>}
                </div>
                {!member.has_signed_in && <p className="invite-status">Invitation pending</p>}
                <dl>
                  <div><dt>Role</dt><dd>{member.access_role === "leader" ? "Leader" : "Member"}</dd></div>
                  <div><dt>Group</dt><dd>{groupLabels.find(({ value }) => value === member.group_label)?.label ?? "None"}</dd></div>
                </dl>
                <div><span className="mobile-label">Positions</span><PositionsList member={member} /></div>
                <div className="member-actions">
                  <button className="text-button" onClick={() => {
                    setEditingMember(member);
                    setInviteOpen(false);
                    setSuccess("");
                  }}>Edit</button>
                  {!member.has_signed_in && (
                    <button className="text-button" disabled={resendingId === member.id} onClick={() => void resendInvite(member)}>
                      {resendingId === member.id ? "Sending…" : "Resend invite"}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
