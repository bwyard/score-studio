import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { tags } from '@lezer/highlight'

const syntax = HighlightStyle.define([
  { tag: [tags.string, tags.special(tags.string)], color: 'var(--color-code-pattern)' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: 'var(--color-code-call)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--color-code-number)' },
  { tag: [tags.keyword, tags.operatorKeyword, tags.modifier], color: 'var(--color-code-word)' },
  { tag: tags.comment, color: 'var(--color-code-comment)' },
])

const theme = EditorView.theme({
  '&': { height: '100%', color: 'var(--color-foreground)', backgroundColor: 'transparent', fontSize: 'var(--text-code)' },
  '&.cm-focused': { outline: 'none' },
  '&.cm-focused .cm-scroller': { boxShadow: 'inset 2px 0 0 var(--color-ring)' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: 'var(--leading-code)', overflow: 'auto' },
  '.cm-content': { padding: '0.75rem 0 4rem', caretColor: 'var(--color-primary)' },
  '.cm-line': { padding: '0 1rem 0 0.75rem' },
  '.cm-gutters': { color: 'var(--color-code-comment)', backgroundColor: 'transparent', border: 'none' },
  '.cm-lineNumbers .cm-gutterElement': { minWidth: '3.25rem', padding: '0 0.75rem 0 0.5rem' },
  '.cm-activeLine': { backgroundColor: 'transparent' },
  '.cm-activeLineGutter': { color: 'var(--color-foreground)', backgroundColor: 'transparent' },
  '&.cm-focused .cm-matchingBracket': { backgroundColor: 'var(--color-muted)', outline: '1px solid var(--color-input)' },
  '.cm-lit': {
    color: 'var(--color-primary-foreground)', backgroundColor: 'var(--color-primary)', borderRadius: '2px', boxShadow: '0 0 0 1px var(--color-primary)',
  },
  '.cm-lit *': { color: 'inherit' },
  '.cm-wrong': {
    backgroundColor: 'color-mix(in oklab, var(--color-destructive) 14%, transparent)',
    boxShadow: 'inset 3px 0 0 var(--color-destructive)',
    textDecoration: 'underline wavy var(--color-destructive) 1px',
    textUnderlineOffset: '4px',
  },
  '.cm-panels': { color: 'var(--color-foreground)', backgroundColor: 'var(--color-popover)' },
  '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--color-border)' },
  '.cm-panel.cm-search': { padding: '0.75rem 2.5rem 0.75rem 1rem', fontFamily: 'var(--font-sans)' },
  '.cm-panel.cm-search label': { display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.8125rem' },
  '.cm-panel.cm-search [name=close]': { top: '0.5rem', right: '0.75rem', width: '1.75rem', height: '1.75rem', fontSize: '1.25rem', color: 'inherit', cursor: 'default' },
  '.cm-textfield': { minHeight: '1.75rem', color: 'inherit', backgroundColor: 'var(--color-background)', border: '1px solid var(--color-input)', borderRadius: '4px', fontFamily: 'inherit', fontSize: '0.8125rem' },
  '.cm-button': { minHeight: '1.75rem', color: 'inherit', backgroundImage: 'none', backgroundColor: 'transparent', border: '1px solid var(--color-input)', borderRadius: '4px', fontFamily: 'inherit', fontSize: '0.8125rem' },
  '.cm-panel :is(button, input):focus-visible': { outline: '2px solid var(--color-ring)', outlineOffset: '2px' },
  '.cm-searchMatch': { backgroundColor: 'transparent', outline: '1px solid var(--color-input)' },
  '.cm-searchMatch.cm-searchMatch-selected': { outline: '2px solid var(--color-foreground)' },
  '.cm-tooltip': { color: 'var(--color-popover-foreground)', backgroundColor: 'var(--color-popover)', border: '1px solid var(--color-border)', borderRadius: '4px' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--font-mono)' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { color: 'var(--color-foreground)', backgroundColor: 'var(--color-muted)', outline: '1px solid var(--color-input)' },
  '.cm-about': { maxWidth: '26rem', padding: '0.5rem 0.75rem', fontSize: '0.8125rem', whiteSpace: 'pre-wrap' },
  '@media (forced-colors: active)': {
    '.cm-lit': { forcedColorAdjust: 'none', color: 'HighlightText', backgroundColor: 'Highlight', boxShadow: 'none' },
    '.cm-wrong': { borderLeft: '3px solid' },
  },
}, { dark: true })

/** How the code looks. The colours are in the theme of the window. */
export const look: Extension = [theme, syntaxHighlighting(syntax)]
