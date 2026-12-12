"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { formatDimensions, formatPrice, getArtworkTransformUrl } from "../../lib/catalogue";
import type { CatalogueWork } from "../shop-catalogue";
import WorkInquiryModal from "../work-inquiry-modal";

function statusLabel(work: CatalogueWork) {
  if (work.status === "sold") return "Sold";
  if (work.status === "reserved") return "Reserved";
  return work.is_new ? "Available · New" : "Available";
}

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function LookCloser({ work, onClose, restoreFocus }: { work: CatalogueWork; onClose: () => void; restoreFocus: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const closeFn = useRef(onClose);
  const restoreFn = useRef(restoreFocus);
  useEffect(() => { closeFn.current = onClose; restoreFn.current = restoreFocus; });

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    window.dispatchEvent(new CustomEvent("cf-audio-effect", { detail: { name: "sparkle", volume: 0.08 } }));
    const onKey = (event: KeyboardEvent) => {
      if (document.body.classList.contains("inquiry-modal-open")) return; // the inquiry modal owns Esc/Tab while it is open
      if (event.key === "Escape") { event.preventDefault(); closeFn.current(); return; }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (!items.length) return;
      const first = items[0]; const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialogRef.current.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.dispatchEvent(new CustomEvent("cf-audio-effect", { detail: { name: "whoosh", volume: 0.08 } }));
      if (opener && opener !== document.body && document.contains(opener)) opener.focus(); else restoreFn.current();
    };
  }, []);

  const image = work.images[0];
  const dimensions = formatDimensions(work);
  return (
    <div className="cf-lc-backdrop" data-cf-overlay onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div aria-labelledby="cf-lc-title" aria-modal="true" className="cf-lc" ref={dialogRef} role="dialog">
        <button aria-label="Close" className="cf-lc-close" onClick={onClose} ref={closeRef} type="button">×</button>
        <div className="cf-lc-art">
          {image ? <img alt={image.alt ?? work.title} src={getArtworkTransformUrl(image.storage_path, 1600)} /> : <div className="cf-lc-noimage">Chroma Fairy</div>}
        </div>
        <div className="cf-lc-info">
          <div className="cf-lc-eyebrow">{work.series_name ?? "Original work"} · {work.year}</div>
          <h2 className="cf-lc-title" id="cf-lc-title">{work.title}</h2>
          <div className="cf-lc-status">{statusLabel(work)}</div>
          <div className="cf-lc-price">{formatPrice(work)}</div>
          {dimensions && <div className="cf-lc-dims"><span>Dimensions</span> {dimensions}</div>}
          <div className="cf-lc-actions">
            <Link className="cf-lc-view" href={`/shop/${work.slug}`}>View piece</Link>
            <WorkInquiryModal workId={work.id} workTitle={work.title} />
          </div>
        </div>
      </div>
    </div>
  );
}
