import type { Notes } from "@/lib/shared";

/** The notes, during a call or after it. */
export function NotesView({ notes }: { notes: Notes }) {
  return (
    <div className="notes">
      <p className="notes-summary">{notes.summary}</p>
      {notes.decisions.length > 0 && (
        <section>
          <h3>Decisions</h3>
          <ul>
            {notes.decisions.map((d, i) => (
              <li key={i}>{d}</li>
            ))}
          </ul>
        </section>
      )}
      {notes.todos.length > 0 && (
        <section>
          <h3>To do</h3>
          <ul className="todos">
            {notes.todos.map((t, i) => (
              <li key={i}>
                {t.task}
                <span>{[t.owner ?? "Nobody yet", t.due].filter(Boolean).join(", ")}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {notes.questions.length > 0 && (
        <section>
          <h3>Still open</h3>
          <ul>
            {notes.questions.map((q, i) => (
              <li key={i}>{q}</li>
            ))}
          </ul>
        </section>
      )}
      {notes.topics.map((t, i) => (
        <section key={i}>
          <h3>{t.title}</h3>
          <ul>
            {t.points.map((p, j) => (
              <li key={j}>{p}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** The notes as Markdown, for pasting anywhere. */
export function notesMarkdown(title: string, date: string, people: string[], notes: Notes): string {
  const list = (heading: string, items: string[]) => (items.length ? `\n## ${heading}\n${items.map((i) => `- ${i}`).join("\n")}\n` : "");
  return [
    `# ${title}\n\n${date}. ${people.join(", ")}.\n\n${notes.summary}\n`,
    list("Decisions", notes.decisions),
    list("To do", notes.todos.map((t) => `${t.task} (${[t.owner ?? "nobody yet", t.due].filter(Boolean).join(", ")})`)),
    list("Still open", notes.questions),
    ...notes.topics.map((t) => list(t.title, t.points)),
  ].join("");
}
