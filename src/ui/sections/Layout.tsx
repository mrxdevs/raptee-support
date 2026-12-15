import type { ReactNode } from "react";
export function Heading({
  title,
  sub,
  children,
}: {
  title: string;
  sub?: string;
  children?: ReactNode;
}) {
  return (
    <div className="ws-heading">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      <div className="ws-actions">{children}</div>
    </div>
  );
}
export function Card({
  title,
  sub,
  children,
}: {
  title: string;
  sub?: string;
  children: ReactNode;
}) {
  return (
    <section className="ws-card">
      <h2>{title}</h2>
      {sub && <p className="ws-sub">{sub}</p>}
      {children}
    </section>
  );
}
export function Tabs({
  names,
  value,
  select,
}: {
  names: string[];
  value: string;
  select: (name: string) => void;
}) {
  return (
    <div className="ws-tabs">
      {names.map((n) => (
        <button aria-pressed={n === value} onClick={() => select(n)} key={n}>
          {n}
        </button>
      ))}
    </div>
  );
}
export function Table({
  columns,
  rows,
}: {
  columns: string[];
  rows: ReactNode[][];
}) {
  return (
    <div className="ws-table">
      <table>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Metrics({ values }: { values: string[][] }) {
  return (
    <div className="ws-metrics">
      {values.map(([name, value, detail]) => (
        <div className="ws-card" key={name}>
          <small>{name}</small>
          <strong>{value}</strong>
          <p>{detail}</p>
        </div>
      ))}
    </div>
  );
}
export function Pill({ children }: { children: ReactNode }) {
  return <span className="ws-pill">{children}</span>;
}
