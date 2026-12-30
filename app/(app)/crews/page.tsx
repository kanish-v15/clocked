const CREWS: [string, string, string][] = [
  ["5 AM Club", "cr-ink", "Before the sun"], ["Night Owls", "cr-night", "Until it's done"], ["100 Pushups", "cr-blue", "Every day"],
  ["10k Club", "cr-flare", "Steps or nothing"], ["20 Pages", "cr-sun", "Before the phone"], ["No Sugar", "cr-green", "Nothing added"],
];

// Crews open after the beta, once there are enough people to fill one.
export default function Crews() {
  return (
    <div className="center">
      <div className="tbar"><h1>Crews</h1></div>
      <div className="crewgrid" aria-hidden="true">
        {CREWS.map(([name, cls, line]) => <div key={name} className={cls}><small>CREW</small><b>{name}</b><small>{line.toUpperCase()}</small></div>)}
      </div>
      <div className="empty">
        <b>Crews open after the beta</b>
        <span>Crews are bigger public groups built around one discipline, with a roll call and weekly crew wars. They need more people than the beta has, so for now it&apos;s just your squad.</span>
      </div>
    </div>
  );
}
