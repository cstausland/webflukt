import { useEffect, useRef, useState } from "react";

interface Props {
  link: string;
  onClose: () => void;
}

/** Characters beyond which some mail and chat programs cut links short. */
const longLink = 8000;

/** The share link of a project, to copy. */
export function ShareDialog({ link, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState<"no" | "yes" | "failed">("no");

  useEffect(() => {
    // The dialog ends with the element; closing it here would report a close to the page.
    const d = dialog.current;
    if (d && !d.open) d.showModal();
    field.current?.select();
  }, []);

  const copy = () => {
    navigator.clipboard.writeText(link).then(
      () => setCopied("yes"),
      () => {
        // Without the clipboard (it needs a secure page), the selected text can be copied by hand.
        field.current?.select();
        setCopied("failed");
      },
    );
  };

  return (
    <dialog ref={dialog} className="share" aria-label="Share link" onClose={onClose}>
      <h2>Share link</h2>
      <p className="note">
        The link holds the project itself: its files and charts, compressed. Opening it shows the project in
        WebFlukt as a project of the reader's own. Nothing is stored on a server.
      </p>
      <textarea ref={field} readOnly value={link} rows={4} aria-label="Link" data-testid="share-link" />
      <p className="note">
        {link.length.toLocaleString("en-GB")} characters.
        {link.length > longLink && " Some mail and chat programs cut long links short; a zip file is safer."}
      </p>
      <div className="dialog-buttons">
        <output className="muted" aria-live="polite">
          {copied === "yes" ? "Copied." : copied === "failed" ? "Copy the selected link with Ctrl+C." : ""}
        </output>
        <button type="button" className="primary" onClick={copy}>
          Copy
        </button>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </dialog>
  );
}
