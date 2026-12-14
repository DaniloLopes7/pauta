import { useEffect, useMemo, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { EditorState } from "@codemirror/state";
import {
  EditorView,
  crosshairCursor,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
} from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import {
  HighlightStyle,
  bracketMatching,
  indentOnInput,
  syntaxHighlighting,
} from "@codemirror/language";
import { tags } from "@lezer/highlight";
import ReactMarkdown from "react-markdown";
import "katex/dist/katex.min.css";
import { prepararMarkdown, REHYPE_PLUGINS, REMARK_PLUGINS } from "../../lib/markdown";

export type EditorMode = "editor" | "split" | "preview";

type EditorMarkdownProps = {
  value: string;
  mode: EditorMode;
  onChange: (value: string) => void;
  onSave: () => void;
};

const highlight = HighlightStyle.define([
  { tag: tags.heading, color: "var(--text)", fontWeight: "700" },
  { tag: tags.strong, fontWeight: "700" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: [tags.link, tags.url], color: "var(--accent)", textDecoration: "underline" },
  { tag: tags.monospace, color: "var(--accent)" },
  { tag: tags.quote, color: "var(--muted)", fontStyle: "italic" },
  { tag: tags.list, color: "var(--accent)" },
  { tag: tags.contentSeparator, color: "var(--muted)" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
]);

const theme = EditorView.theme({
  "&": {
    color: "var(--text)",
    backgroundColor: "var(--surface)",
    fontSize: "14px",
    height: "100%",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    fontFamily: "inherit",
    lineHeight: "1.7",
    overflow: "auto",
  },
  ".cm-content": {
    padding: "18px 16px 64px",
    caretColor: "var(--accent)",
  },
  ".cm-line": { padding: "0 2px" },
  ".cm-gutters": {
    backgroundColor: "var(--surface)",
    color: "var(--muted)",
    border: "none",
    paddingLeft: "4px",
  },
  ".cm-activeLine": {
    backgroundColor: "color-mix(in srgb, var(--alt) 60%, transparent)",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "transparent",
    color: "var(--text)",
  },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection": {
    backgroundColor: "color-mix(in srgb, var(--accent) 26%, transparent)",
  },
  ".cm-cursor": { borderLeftColor: "var(--accent)" },
  ".cm-searchMatch": {
    backgroundColor: "color-mix(in srgb, var(--accent) 28%, transparent)",
  },
  ".cm-searchMatch.cm-searchMatch-selected": {
    backgroundColor: "color-mix(in srgb, var(--accent) 45%, transparent)",
  },
  ".cm-panels": {
    backgroundColor: "var(--alt)",
    color: "var(--text)",
    borderColor: "var(--border)",
  },
  ".cm-panels input, .cm-panels button": {
    backgroundColor: "var(--surface)",
    color: "var(--text)",
    border: "1px solid var(--border)",
    borderRadius: "8px",
    padding: "4px 8px",
    font: "inherit",
  },
  ".cm-tooltip": {
    backgroundColor: "var(--surface)",
    color: "var(--text)",
    border: "1px solid var(--border)",
  },
});

export function EditorMarkdown({
  value,
  mode,
  onChange,
  onSave,
}: EditorMarkdownProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  const initialValue = useRef(value);
  const applying = useRef(false);

  onChangeRef.current = onChange;
  onSaveRef.current = onSave;

  const wrap = (before: string, after: string) => {
    const view = viewRef.current;
    if (!view) {
      return;
    }
    const { from, to } = view.state.selection.main;
    const selected = view.state.sliceDoc(from, to);
    view.dispatch({
      changes: { from, to, insert: `${before}${selected}${after}` },
      selection: {
        anchor: from + before.length,
        head: from + before.length + selected.length,
      },
    });
    view.focus();
  };

  const prefix = (text: string) => {
    const view = viewRef.current;
    if (!view) {
      return;
    }
    const { from, to } = view.state.selection.main;
    const first = view.state.doc.lineAt(from);
    const last = view.state.doc.lineAt(to);
    const changes = [];
    for (let number = first.number; number <= last.number; number += 1) {
      const line = view.state.doc.line(number);
      changes.push({ from: line.from, insert: text });
    }
    view.dispatch({ changes });
    view.focus();
  };

  const toggleHeading = () => {
    const view = viewRef.current;
    if (!view) {
      return;
    }
    const { from } = view.state.selection.main;
    const line = view.state.doc.lineAt(from);
    if (line.text.startsWith("# ")) {
      view.dispatch({
        changes: { from: line.from, to: line.from + 2, insert: "" },
      });
    } else {
      view.dispatch({ changes: { from: line.from, insert: "# " } });
    }
    view.focus();
  };

  const insertCode = () => {
    const view = viewRef.current;
    if (!view) {
      return;
    }
    const { from, to } = view.state.selection.main;
    const selected = view.state.sliceDoc(from, to);
    const insert = `\n\`\`\`\n${selected}\n\`\`\`\n`;
    view.dispatch({ changes: { from, to, insert } });
    view.focus();
  };

  const insertLink = () => {
    const view = viewRef.current;
    if (!view) {
      return;
    }
    const url = window.prompt("Endereço do link", "https://");
    if (!url) {
      return;
    }
    const { from, to } = view.state.selection.main;
    const selected = view.state.sliceDoc(from, to) || "texto";
    view.dispatch({ changes: { from, to, insert: `[${selected}](${url})` } });
    view.focus();
  };

  const insertTable = () => {
    const view = viewRef.current;
    if (!view) {
      return;
    }
    const table = "| Coluna | Coluna |\n| --- | --- |\n|  |  |\n";
    const { from, to } = view.state.selection.main;
    view.dispatch({
      changes: { from, to, insert: table },
      selection: { anchor: from + table.length },
    });
    view.focus();
  };

  useEffect(() => {
    if (!hostRef.current) {
      return;
    }
    const state = EditorState.create({
      doc: initialValue.current,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        bracketMatching(),
        rectangularSelection(),
        crosshairCursor(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        markdown({ base: markdownLanguage }),
        syntaxHighlighting(highlight),
        EditorView.lineWrapping,
        theme,
        keymap.of([
          {
            key: "Mod-b",
            run: () => {
              wrap("**", "**");
              return true;
            },
          },
          {
            key: "Mod-i",
            run: () => {
              wrap("*", "*");
              return true;
            },
          },
          {
            key: "Mod-s",
            run: () => {
              onSaveRef.current();
              return true;
            },
          },
          ...defaultKeymap,
          ...historyKeymap,
          ...searchKeymap,
          indentWithTab,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !applying.current) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });
    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) {
      return;
    }
    const current = view.state.doc.toString();
    if (current === value) {
      return;
    }
    applying.current = true;
    view.dispatch({
      changes: { from: 0, to: current.length, insert: value },
    });
    applying.current = false;
  }, [value]);

  const words = useMemo(
    () => value.trim().split(/\s+/).filter(Boolean).length,
    [value],
  );
  const characters = value.length;

  return (
    <div className={`editor-shell mode-${mode}`}>
      {mode !== "preview" ? (
        <div className="editor-toolbar" role="toolbar" aria-label="Formatação">
          <button
            type="button"
            className="tool"
            title="Título"
            onMouseDown={(event) => {
              event.preventDefault();
              toggleHeading();
            }}
          >
            H
          </button>
          <button
            type="button"
            className="tool strong"
            title="Negrito (Ctrl+B)"
            onMouseDown={(event) => {
              event.preventDefault();
              wrap("**", "**");
            }}
          >
            B
          </button>
          <button
            type="button"
            className="tool italic"
            title="Itálico (Ctrl+I)"
            onMouseDown={(event) => {
              event.preventDefault();
              wrap("*", "*");
            }}
          >
            I
          </button>
          <button
            type="button"
            className="tool"
            title="Lista"
            onMouseDown={(event) => {
              event.preventDefault();
              prefix("- ");
            }}
          >
            • Lista
          </button>
          <button
            type="button"
            className="tool"
            title="Tarefas"
            onMouseDown={(event) => {
              event.preventDefault();
              prefix("- [ ] ");
            }}
          >
            ☑ Tarefas
          </button>
          <button
            type="button"
            className="tool"
            title="Citação"
            onMouseDown={(event) => {
              event.preventDefault();
              prefix("> ");
            }}
          >
            “ ”
          </button>
          <button
            type="button"
            className="tool"
            title="Código"
            onMouseDown={(event) => {
              event.preventDefault();
              insertCode();
            }}
          >
            {"</>"}
          </button>
          <button
            type="button"
            className="tool"
            title="Link"
            onMouseDown={(event) => {
              event.preventDefault();
              insertLink();
            }}
          >
            Link
          </button>
          <button
            type="button"
            className="tool"
            title="Tabela"
            onMouseDown={(event) => {
              event.preventDefault();
              insertTable();
            }}
          >
            Tabela
          </button>
          <span className="editor-toolbar-spacer" />
          <span className="editor-count">
            {words} {words === 1 ? "palavra" : "palavras"} · {characters} caracteres
          </span>
        </div>
      ) : null}
      <div className="editor-body">
        <div
          ref={hostRef}
          className="cm-host"
          style={mode === "preview" ? { display: "none" } : undefined}
        />
        {mode !== "editor" ? (
          <div className="md-preview" aria-label="Prévia da anotação">
            {value.trim() ? (
              <ReactMarkdown
                remarkPlugins={REMARK_PLUGINS}
                rehypePlugins={REHYPE_PLUGINS}
                components={{
                  a: ({ href, children }) => (
                    <a
                      href={href}
                      onClick={(event) => {
                        event.preventDefault();
                        if (href && /^https?:\/\//i.test(href)) {
                          void invoke("open_material_link", { url: href }).catch(
                            () => undefined,
                          );
                        }
                      }}
                    >
                      {children}
                    </a>
                  ),
                  img: ({ alt }) => (
                    <span className="md-image-note">
                      {alt ? `Imagem: ${alt}` : "Imagem"}
                    </span>
                  ),
                }}
              >
                {prepararMarkdown(value)}
              </ReactMarkdown>
            ) : (
              <div className="mut sm">Nada escrito ainda.</div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
