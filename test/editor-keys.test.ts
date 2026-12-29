import assert from 'node:assert/strict';
import { test } from 'node:test';
import { history, redo, undo } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState, type Transaction } from '@codemirror/state';
import {
  backspaceEmptyListItem,
  continueOrExitList,
  isEmptyListItem,
  isEmptyQuoteLine,
  type CommandTarget,
} from '../src/views/quick-note/list-commands';

function editor(doc: string, cursor = doc.length): { target: CommandTarget; text: () => string; cursor: () => number } {
  let state = EditorState.create({
    doc,
    selection: { anchor: cursor },
    extensions: [markdown({ base: markdownLanguage, addKeymap: false }), history()],
  });
  const target: CommandTarget = {
    get state() {
      return state;
    },
    dispatch(tr: Transaction) {
      state = tr.state;
    },
  };
  return {
    target,
    text: () => state.doc.toString(),
    cursor: () => state.selection.main.head,
  };
}

function type(target: CommandTarget, text: string): void {
  const from = target.state.selection.main.from;
  const to = target.state.selection.main.to;
  target.dispatch(
    target.state.update({
      changes: { from, to, insert: text },
      selection: { anchor: from + text.length },
      userEvent: 'input.type',
    }),
  );
}

test('empty list markers are recognized for bullets, numbers, and checkboxes', () => {
  assert.equal(isEmptyListItem('- '), true);
  assert.equal(isEmptyListItem('* '), true);
  assert.equal(isEmptyListItem('+ '), true);
  assert.equal(isEmptyListItem('1. '), true);
  assert.equal(isEmptyListItem('2) '), true);
  assert.equal(isEmptyListItem('- [ ] '), true);
  assert.equal(isEmptyListItem('- [x]'), true);
  assert.equal(isEmptyListItem('- [ ] only'), false);
  assert.equal(isEmptyListItem('- item'), false);
});

test('Enter on an empty checkbox exits the list so the next typing is plain text', () => {
  const view = editor('- [ ] only\n- [ ] ');
  assert.equal(continueOrExitList(view.target), true);
  assert.equal(view.text(), '- [ ] only\n');
  type(view.target, 'plain after exit');
  assert.equal(view.text(), '- [ ] only\nplain after exit');
});

test('Enter on empty bullet and numbered items exits the list', () => {
  const bullet = editor('- only\n- ');
  assert.equal(continueOrExitList(bullet.target), true);
  assert.equal(bullet.text(), '- only\n');
  type(bullet.target, 'after bullet');
  assert.equal(bullet.text(), '- only\nafter bullet');

  const numbered = editor('1. only\n2. ');
  assert.equal(continueOrExitList(numbered.target), true);
  assert.equal(numbered.text(), '1. only\n');
  type(numbered.target, 'after number');
  assert.equal(numbered.text(), '1. only\nafter number');
});

test('empty quote lines are recognized', () => {
  assert.equal(isEmptyQuoteLine('>'), true);
  assert.equal(isEmptyQuoteLine('> '), true);
  assert.equal(isEmptyQuoteLine('> > '), true);
  assert.equal(isEmptyQuoteLine('> quoted line'), false);
});

test('Enter on an empty quote exits the quote so the next typing is plain text', () => {
  const view = editor('> quoted line\n> ');
  assert.equal(continueOrExitList(view.target), true);
  assert.equal(view.text(), '> quoted line\n\n');
  type(view.target, 'plain after quote');
  assert.equal(view.text(), '> quoted line\n\nplain after quote');
});

test('Enter still continues a non-empty quote line', () => {
  const view = editor('> quoted line');
  assert.equal(continueOrExitList(view.target), true);
  assert.equal(view.text(), '> quoted line\n> ');
});

test('Enter still continues a non-empty list item', () => {
  const view = editor('- [ ] only');
  assert.equal(continueOrExitList(view.target), true);
  assert.equal(view.text(), '- [ ] only\n- [ ] ');
});

test('Backspace on an empty bullet removes the marker without leaving spaces', () => {
  const view = editor('- only\n- ');
  assert.equal(backspaceEmptyListItem(view.target), true);
  assert.equal(view.text(), '- only\n');
});

test('undo and redo restore a replaced selection without dropping or duplicating text', () => {
  const view = editor('OLDTEXT');
  view.target.dispatch(view.target.state.update({ selection: { anchor: 0, head: 7 } }));
  type(view.target, 'NEWTEXT');
  assert.equal(view.text(), 'NEWTEXT');
  assert.equal(undo(view.target), true);
  assert.equal(view.text(), 'OLDTEXT');
  assert.equal(redo(view.target), true);
  assert.equal(view.text(), 'NEWTEXT');
});

test('loading a saved note is not part of undo history', () => {
  let state = EditorState.create({
    doc: 'saved note',
    selection: { anchor: 'saved note'.length },
    extensions: [history()],
  });
  const target: CommandTarget = {
    get state() {
      return state;
    },
    dispatch(tr: Transaction) {
      state = tr.state;
    },
  };
  type(target, ' plus');
  assert.equal(state.doc.toString(), 'saved note plus');
  assert.equal(undo(target), true);
  assert.equal(state.doc.toString(), 'saved note');
  assert.equal(undo(target), false);
  assert.equal(redo(target), true);
  assert.equal(state.doc.toString(), 'saved note plus');
  assert.equal(redo(target), false);
  assert.equal(state.doc.toString(), 'saved note plus');
});
