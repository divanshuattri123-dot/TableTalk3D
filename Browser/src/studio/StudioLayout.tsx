import type { ReactNode } from "react";
import type { StudioGame } from "./catalog";
import "./studio.css";

export function StudioLayout({ children, gamesPage = false }: { children: ReactNode; gamesPage?: boolean }) {
  return (
    <>
      <a className="studio-skip-link" href="#studio-content">Skip to content</a>
      <header className="studio-header">
        <div className="studio-width studio-header-inner">
          <a className="studio-brand" href="./">
            <span className="studio-mark" aria-hidden="true"><i /><i /><i /><i /></span>
            <span>Table Talk <small>Productions</small></span>
          </a>
          <nav aria-label="Studio navigation">
            <a className="studio-games-link" href="./" aria-current={gamesPage ? "page" : undefined}>Games</a>
          </nav>
        </div>
      </header>
      {children}
    </>
  );
}

const statuses = { released: "Available now", preview: "Playable preview", "coming-soon": "Coming Soon" };

export function GameStatus({ status }: { status: StudioGame["status"] }) {
  return <span className={`studio-status ${status}`}>{statuses[status]}</span>;
}

export function StudioArrow() {
  return <span className="studio-arrow" aria-hidden="true">↗</span>;
}
