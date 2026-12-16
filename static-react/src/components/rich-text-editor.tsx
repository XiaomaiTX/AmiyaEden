import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Link from '@tiptap/extension-link'
import Image from '@tiptap/extension-image'
import Underline from '@tiptap/extension-underline'
import {
  Bold,
  Code,
  ImagePlus,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Quote,
  Redo2,
  Strikethrough,
  Underline as UnderlineIcon,
  Undo2,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useI18n } from '@/i18n'
import { Button } from '@/components/ui/button'

import { FormDialog } from '@/components/ui/form-dialog'
import { Input } from '@/components/ui/input'
import { Tooltip, TooltipTrigger } from '@/components/ui/tooltip'

const MAX_IMAGE_BYTES = 8 * 1024 * 1024

export function RichTextEditor({
  value,
  onChange,
  ariaLabel,
  imageUploadLabel,
  maxImages,
}: {
  value: string
  onChange: (value: string) => void
  /** Enables local PNG/JPEG upload as data URLs instead of prompting for an image URL. */
  imageUploadLabel?: string
  /** Upper bound on images in the whole document, checked before each upload. */
  maxImages?: number
  ariaLabel: string
}) {
  const { t } = useI18n()
  const [notice, setNotice] = useState('')
  const [target, setTarget] = useState<{ kind: 'link' | 'image'; from: number; to: number } | null>(
    null
  )
  const [address, setAddress] = useState('')
  const [invalid, setInvalid] = useState(false)
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3, 4] }, underline: false, link: false }),
      Underline,
      Link.configure({ openOnClick: false }),
      Image.configure({ allowBase64: Boolean(imageUploadLabel) }),
    ],
    content: value,
    onUpdate: ({ editor: instance }) => onChange(instance.getHTML()),
  })
  useEffect(() => {
    if (editor && value !== editor.getHTML())
      editor.commands.setContent(value, { emitUpdate: false })
  }, [editor, value])
  useEditorState({ editor, selector: ({ transactionNumber }) => transactionNumber })
  if (!editor) return null
  const countImages = () => {
    let count = 0
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'image') count++
    })
    return count
  }
  function openAddress(kind: 'link' | 'image') {
    if (!editor) return
    const { from, to } = editor.state.selection
    setAddress(kind === 'link' ? String(editor.getAttributes('link').href ?? '') : '')
    setInvalid(false)
    setTarget({ kind, from, to })
  }
  const submitAddress = () => {
    if (!target) return
    const url = address.trim()
    if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) {
      setInvalid(true)
      return
    }
    const chain = editor.chain().focus().setTextSelection({ from: target.from, to: target.to })
    if (target.kind === 'image') chain.setImage({ src: url }).run()
    else chain.extendMarkRange('link').setLink({ href: url }).run()
    setTarget(null)
  }
  const setImage = () => {
    setNotice('')
    if (imageUploadLabel) {
      if (maxImages !== undefined && countImages() >= maxImages) {
        setNotice(t('richTextEditor.tooManyImages', { count: maxImages }))
        return
      }
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = 'image/png,image/jpeg'
      input.onchange = () => {
        const file = input.files?.[0]
        if (!file) return
        if (
          (file.type !== 'image/png' && file.type !== 'image/jpeg') ||
          file.size > MAX_IMAGE_BYTES
        ) {
          setNotice(t('richTextEditor.imageRejected'))
          return
        }
        const reader = new FileReader()
        reader.onload = () => {
          if (editor.isDestroyed) return
          if (maxImages !== undefined && countImages() >= maxImages) {
            setNotice(t('richTextEditor.tooManyImages', { count: maxImages }))
            return
          }
          editor
            .chain()
            .focus()
            .setImage({ src: String(reader.result) })
            .run()
        }
        reader.onerror = () => setNotice(t('richTextEditor.imageRejected'))
        reader.readAsDataURL(file)
      }
      input.click()
      return
    }
    openAddress('image')
  }
  const actions = [
    [Bold, () => editor.chain().focus().toggleBold().run(), 'bold'],
    [Italic, () => editor.chain().focus().toggleItalic().run(), 'italic'],
    [UnderlineIcon, () => editor.chain().focus().toggleUnderline().run(), 'underline'],
    [Strikethrough, () => editor.chain().focus().toggleStrike().run(), 'strikethrough'],
    [List, () => editor.chain().focus().toggleBulletList().run(), 'bulletList'],
    [ListOrdered, () => editor.chain().focus().toggleOrderedList().run(), 'orderedList'],
    [Quote, () => editor.chain().focus().toggleBlockquote().run(), 'quote'],
    [Code, () => editor.chain().focus().toggleCodeBlock().run(), 'codeBlock'],
    [LinkIcon, () => openAddress('link'), 'link'],
    [ImagePlus, setImage, 'image'],
    [Undo2, () => editor.chain().focus().undo().run(), 'undo'],
    [Redo2, () => editor.chain().focus().redo().run(), 'redo'],
  ] as const
  return (
    <div className="rounded-lg border bg-background">
      <div className="flex flex-wrap gap-1 border-b p-2">
        {actions.map(([Icon, action, key]) => {
          const label =
            key === 'image' && imageUploadLabel ? imageUploadLabel : t(`richTextEditor.${key}`)
          const mark = key === 'strikethrough' ? 'strike' : key === 'quote' ? 'blockquote' : key
          const pressed = ['undo', 'redo', 'image'].includes(key)
            ? undefined
            : editor.isActive(mark)
          const disabled =
            (key === 'undo' && !editor.can().undo()) || (key === 'redo' && !editor.can().redo())
          const button = (
            <Button
              type="button"
              size="icon"
              variant={pressed ? 'secondary' : 'ghost'}
              aria-pressed={pressed}
              isDisabled={disabled}
              onPress={action}
              aria-label={label}
            >
              <Icon />
            </Button>
          )
          return (
            <span
              key={key}
              className={['bulletList', 'link', 'undo'].includes(key) ? 'border-l pl-1' : undefined}
            >
              {disabled ? (
                button
              ) : (
                <TooltipTrigger>
                  {button}
                  <Tooltip>{label}</Tooltip>
                </TooltipTrigger>
              )}
            </span>
          )
        })}
      </div>
      {target && (
        <FormDialog
          open
          title={t(`richTextEditor.${target.kind}Prompt`)}
          closeLabel={t('common.close')}
          onClose={() => {
            setTarget(null)
            editor.commands.focus()
          }}
        >
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault()
              event.stopPropagation()
              submitAddress()
            }}
          >
            <Input
              autoFocus
              inputMode="url"
              aria-label={t(`richTextEditor.${target.kind}Prompt`)}
              value={address}
              aria-invalid={invalid}
              onChange={(event) => {
                setAddress(event.target.value)
                setInvalid(false)
              }}
            />
            {invalid && (
              <p role="alert" className="text-destructive">
                {t('common.invalidUrl')}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onPress={() => {
                  setTarget(null)
                  editor.commands.focus()
                }}
              >
                {t('common.cancel')}
              </Button>
              <Button type="submit">{t(`richTextEditor.${target.kind}`)}</Button>
            </div>
          </form>
        </FormDialog>
      )}
      {notice && (
        <p role="alert" className="border-b px-3 py-2 text-xs text-destructive">
          {notice}
        </p>
      )}
      <EditorContent
        editor={editor}
        aria-label={ariaLabel}
        className="min-h-32 p-3 text-sm [&_.ProseMirror]:min-h-24 [&_.ProseMirror]:outline-none [&_img]:max-w-full"
      />
    </div>
  )
}
