import { useState } from "react";
import { presidentSimulator } from "../studio/catalog";
import { createRoomCode, createSeatToken, normalizeRoom, savedSeat, usePresidentRoom } from "./room";
import type { Session } from "./room";
import { TOTAL_ROUNDS } from "./engine";
import CountryDesk from "./CountryDesk";
import { CountrySelection } from "./WorldDesk";

const invitedRoom = normalizeRoom(new URLSearchParams(location.search).get("room") || "");

function initialSession(): Session | undefined {
  const seat = invitedRoom.length === 6 && savedSeat(invitedRoom);
  if (seat) return { ...seat, room: invitedRoom };
}

function Invite({ room }: { room: string }) {
  const [message, setMessage] = useState("");
  const href = new URL("./president-game.html", location.href);
  href.searchParams.set("room", room);

  return <div className="pres-invite">
    <p>Room code <strong>{room}</strong></p>
    <button type="button" className="pres-secondary" onClick={async () => {
      try { await navigator.clipboard.writeText(href.href); setMessage("Invite copied."); }
      catch { setMessage("Copy the link below or share the room code."); }
    }}>Copy invite</button>
    {message && <p className="pres-invite-result" role="status">{message}</p>}
    <details><summary>Show invite link</summary><input aria-label="Invite link" readOnly value={href.href} onFocus={event => event.currentTarget.select()} /></details>
  </div>;
}

function PresidentRoom({ session, onBack }: { session: Session; onBack: () => void }) {
  const { snapshot, connection, you, message, clockOffset, send } = usePresidentRoom(session);
  const youCountry = snapshot?.countries.find(country => country.id === you);

  if (!snapshot || !youCountry) return <section className="pres-panel pres-connecting">
    <h1>{connection === "closed" ? "Couldn’t open the room" : `Opening room ${session.room}`}</h1>
    <p role="status">{message || "Connecting to the multiplayer server…"}</p>
    <button type="button" className="pres-secondary" onClick={onBack}>Back to room setup</button>
  </section>;

  const connected = connection === "connected";
  if (snapshot.phase === "lobby") {
    return <section className="pres-panel pres-lobby">
      <div className="pres-lobby-header">
        <div><h1>Room lobby</h1><p>{snapshot.countries.length} / 4 presidents · {TOTAL_ROUNDS} rounds</p></div>
        <Invite room={session.room} />
      </div>
      <CountrySelection state={snapshot} country={youCountry} connected={connected} send={send} />
      <div className="pres-country-grid">
        {snapshot.countries.map(country => <article className="pres-country" key={country.id} data-seat={snapshot.countries.indexOf(country)}>
          <p className="pres-eyebrow">{country.id === you ? "Your country" : country.name}</p>
          <h2>{country.country}</h2>
          <p>{country.id === snapshot.hostId ? "Host" : country.id === you ? "Seated" : "President"}</p>
          <dl><div><dt>Treasury</dt><dd>{country.treasury}</dd></div><div><dt>Food</dt><dd>{country.food}</dd></div></dl>
        </article>)}
      </div>
      {!connected && <p className="pres-notice" role="status">Reconnecting to the room…</p>}
      {message && <p className="pres-notice" role="alert">{message}</p>}
      <div className="pres-lobby-actions">
        {snapshot.hostId === you ? <button type="button" className="pres-primary"
          disabled={!connected || snapshot.countries.length < 2} onClick={() => send({ type: "start" })}>Start election term</button>
          : <p>Waiting for the host to start.</p>}
        {snapshot.countries.length < 2 && <p>Share your invite. A match needs at least two presidents.</p>}
      </div>
    </section>;
  }

  return <CountryDesk state={snapshot} country={youCountry} connected={connected}
    message={message} clockOffset={clockOffset} send={send} />;
}

export default function PresidentApp() {
  const [session, setSession] = useState(initialSession);
  const [room, setRoom] = useState(invitedRoom);
  const [name, setName] = useState(() => savedSeat(invitedRoom)?.name ?? "");

  function enter(create: boolean) {
    const code = create ? createRoomCode() : room;
    if (code.length !== 6 || !name.trim()) return;
    setSession({ room: code, name: name.trim(), token: savedSeat(code)?.token ?? createSeatToken(), create });
  }

  return <main className="studio-width pres-app" id="studio-content">
    <a className="studio-back" href="./president.html"><span aria-hidden="true">←</span> President Simulator</a>
    {session
      ? <PresidentRoom key={session.room} session={session} onBack={() => setSession(undefined)} />
      : <section className="pres-entry" aria-labelledby="pres-play-title">
        <img {...presidentSimulator.artwork} alt="" fetchPriority="high" />
        <div className="pres-entry-intro">
          <p className="pres-eyebrow">Multiplayer preview</p>
          <h1 id="pres-play-title">President Simulator</h1>
          <p>Choose a country on the world map. Make alliances, negotiate trade, and respond to eight rounds of world crises before election day.</p>
        </div>
        <form className="pres-panel pres-room-form" onSubmit={event => { event.preventDefault(); enter(false); }}>
          <h2>Assemble your summit</h2>
          <p>2–4 players · Up to two minutes per round</p>
          <label>President’s name<input value={name} onChange={event => setName(event.target.value)} autoComplete="nickname" maxLength={24} required /></label>
          <button className="pres-primary" type="button" disabled={!name.trim()} onClick={() => enter(true)}>Create room</button>
          <label>Join with a room code<input value={room} onChange={event => setRoom(normalizeRoom(event.target.value))}
            autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="ABCDEF" maxLength={6} /></label>
          <button className="pres-secondary" disabled={room.length !== 6 || !name.trim()} type="submit">Join room</button>
        </form>
      </section>}
  </main>;
}
