import { useEditor, EditorContent, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { useEffect } from 'react';
import { sanitizeHtml } from '../lib/format';

function Tool({ editor, label, active, run }: { editor: Editor; label: string; active: boolean; run: (e: Editor) => void }) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => run(editor)}
      aria-pressed={active}
      className={`h-8 min-w-8 rounded-lg px-2 text-sm font-bold ${active ? 'bg-moss text-white' : 'text-ink-soft hover:bg-ink/5'}`}
    >
      {label}
    </button>
  );
}

export function RichTextEditor({ value, onChange, placeholder }: { value: string; onChange: (html: string) => void; placeholder?: string }) {
  const editor = useEditor({
    extensions: [StarterKit.configure({ heading: { levels: [2, 3] }, codeBlock: false, horizontalRule: false })],
    content: value,
    editorProps: {
      attributes: {
        class: 'tiptap prose-clue min-h-36 px-4 py-3 text-lg leading-relaxed',
        'data-placeholder': placeholder ?? '',
        'aria-label': 'Clue text',
      },
    },
    onUpdate: ({ editor }) => onChange(sanitizeHtml(editor.isEmpty ? '' : editor.getHTML())),
  });

  // Swap content when switching to a different puzzle.
  useEffect(() => {
    if (editor && !editor.isFocused && editor.getHTML() !== value) editor.commands.setContent(value || '', { emitUpdate: false });
  }, [editor, value]);

  if (!editor) return null;
  return (
    <div className="overflow-hidden rounded-xl bg-white ring-1 ring-ink/15 focus-within:ring-2 focus-within:ring-moss">
      <div className="flex flex-wrap gap-0.5 border-b border-ink/10 bg-chalk/60 p-1">
        <Tool editor={editor} label="B" active={editor.isActive('bold')} run={(e) => e.chain().focus().toggleBold().run()} />
        <Tool editor={editor} label="I" active={editor.isActive('italic')} run={(e) => e.chain().focus().toggleItalic().run()} />
        <Tool editor={editor} label="H" active={editor.isActive('heading', { level: 2 })} run={(e) => e.chain().focus().toggleHeading({ level: 2 }).run()} />
        <Tool editor={editor} label="• List" active={editor.isActive('bulletList')} run={(e) => e.chain().focus().toggleBulletList().run()} />
        <Tool editor={editor} label="1. List" active={editor.isActive('orderedList')} run={(e) => e.chain().focus().toggleOrderedList().run()} />
        <Tool editor={editor} label="Quote" active={editor.isActive('blockquote')} run={(e) => e.chain().focus().toggleBlockquote().run()} />
      </div>
      <EditorContent editor={editor} />
    </div>
  );
}
