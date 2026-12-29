import { deleteMarkupBackward, insertNewlineContinueMarkup } from '@codemirror/lang-markdown';
import type { EditorState, Transaction } from '@codemirror/state';

export interface CommandTarget {
  state: EditorState;
  dispatch: (tr: Transaction) => void;
}

const EMPTY_CHECKBOX = /^\s*[-*+]\s+\[[ xX]\]\s*$/;
const EMPTY_BULLET = /^\s*[-*+]\s*$/;
const EMPTY_NUMBERED = /^\s*\d+[.)]\s*$/;
const EMPTY_QUOTE = /^\s*(?:>\s*)+$/;

export function isEmptyListItem(line: string): boolean {
  return EMPTY_CHECKBOX.test(line) || EMPTY_BULLET.test(line) || EMPTY_NUMBERED.test(line);
}

export function isEmptyQuoteLine(line: string): boolean {
  return EMPTY_QUOTE.test(line);
}

export function continueOrExitList(view: CommandTarget): boolean {
  const selection = view.state.selection.main;
  if (selection.empty) {
    const line = view.state.doc.lineAt(selection.head);
    if (isEmptyListItem(line.text) || isEmptyQuoteLine(line.text)) {
      const exitingQuote = isEmptyQuoteLine(line.text);
      view.dispatch(
        view.state.update({
          changes: { from: line.from, to: line.to, insert: exitingQuote ? '\n' : '' },
          selection: { anchor: exitingQuote ? line.from + 1 : line.from },
          scrollIntoView: true,
          userEvent: 'input',
        }),
      );
      return true;
    }
  }
  return insertNewlineContinueMarkup(view);
}

export function backspaceEmptyListItem(view: CommandTarget): boolean {
  const selection = view.state.selection.main;
  if (selection.empty) {
    const line = view.state.doc.lineAt(selection.head);
    if (isEmptyListItem(line.text) && selection.head === line.to) {
      view.dispatch(
        view.state.update({
          changes: { from: line.from, to: line.to, insert: '' },
          selection: { anchor: line.from },
          scrollIntoView: true,
          userEvent: 'delete',
        }),
      );
      return true;
    }
  }
  return deleteMarkupBackward(view);
}
