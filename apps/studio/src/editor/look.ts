import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { FAMILIES } from '@score/studio'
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
    color: 'var(--color-primary-foreground)', backgroundColor: 'var(--lit)', borderRadius: '2px', boxShadow: '0 0 0 1px var(--lit)',
  },
  '.cm-lit *': { color: 'inherit' },
  ...Object.fromEntries(FAMILIES.map(family => [`.cm-lit-${family}`, { '--lit': `var(--color-sound-${family})` }])),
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
  // The editor makes it lower where there is less room, and then the list has to scroll.
  '.cm-tooltip.cm-tooltip-autocomplete': { display: 'flex', flexDirection: 'column' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': { minHeight: '0', minWidth: 'min(18rem, 100vw - 1rem)', maxWidth: 'min(26rem, 100vw - 1rem)', maxHeight: 'min(15rem, 40vh)', padding: '0.25rem 0', fontFamily: 'var(--font-mono)', fontSize: '0.875rem' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { display: 'flex', alignItems: 'baseline', gap: '0.75rem', padding: '0.2rem 0.75rem', lineHeight: '1.25rem' },
  '.cm-tooltip-autocomplete .cm-completionLabel': { flexShrink: '0', color: 'var(--color-code-call)' },
  '.cm-tooltip-autocomplete .cm-completionMatchedText': { textDecoration: 'none', fontWeight: '700' },
  '.cm-tooltip-autocomplete .cm-completionDetail': { flex: '1', minWidth: '0', marginLeft: '0', overflow: 'hidden', textOverflow: 'ellipsis', fontStyle: 'normal', fontSize: '0.75rem', color: 'var(--color-muted-foreground)' },
  '.cm-sort': { flexShrink: '0', fontSize: '0.75rem', color: 'var(--color-muted-foreground)' },
  '.cm-unfit .cm-completionLabel': { color: 'var(--color-muted-foreground)' },
  '.cm-unfit .cm-sort': { color: 'var(--color-destructive)' },
  '.cm-tooltip.cm-completionInfo': { width: '22rem', padding: '0', overflow: 'auto', whiteSpace: 'normal' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { color: 'var(--color-foreground)', backgroundColor: 'var(--color-muted)', outline: '1px solid var(--color-input)' },
  '.cm-about': { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.375rem', maxWidth: 'min(26rem, 100vw - 1rem)', padding: '0.5rem 0.75rem', fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', lineHeight: '1.25rem' },
  '.cm-about :is(p, pre)': { margin: '0', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
  '.cm-about :is(strong, pre)': { fontWeight: '400', color: 'var(--color-code-call)' },
  '.cm-brief .cm-about': { display: '-webkit-box', '-webkit-box-orient': 'vertical', '-webkit-line-clamp': 'var(--lines)', overflow: 'hidden', padding: '0', margin: '0.5rem 0.75rem' },
  '.cm-about code': { fontFamily: 'inherit', color: 'var(--color-code-pattern)' },
  '.cm-about .cm-warning': { color: 'var(--color-destructive)' },
  '.cm-about button': { minHeight: '1.5rem', padding: '0', color: 'inherit', backgroundColor: 'transparent', border: 'none', fontFamily: 'inherit', fontSize: 'inherit', textDecoration: 'underline', textUnderlineOffset: '3px', cursor: 'pointer' },
  // In a narrow window they need the room above or below it.
  '@media (max-width: 40rem)': {
    '.cm-tooltip.cm-tooltip-autocomplete > ul': { maxHeight: '8rem' },
  },
  // In a low window the details need the room beside the list.
  '@media (min-width: 40rem) and (max-height: 32rem)': {
    '.cm-tooltip.cm-tooltip-autocomplete > ul': { maxWidth: '19rem' },
  },
  '@media (forced-colors: active)': {
    '.cm-lit': { forcedColorAdjust: 'none', color: 'HighlightText', backgroundColor: 'Highlight', boxShadow: 'none' },
    '.cm-wrong': { borderLeft: '3px solid' },
    '.cm-tooltip-autocomplete ul li[aria-selected]': { outline: '2px solid Highlight', outlineOffset: '-2px' },
  },
}, { dark: true })

/** How the code looks. The colours are in the theme of the window. */
export const look: Extension = [theme, syntaxHighlighting(syntax)]
