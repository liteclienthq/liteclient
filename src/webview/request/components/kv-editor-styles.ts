import { css } from 'lit';

/**
 * Shared layout, row, checkbox, delete button, and variable-autocomplete styles
 * used by key-value table editors (lc-key-value-editor & lc-form-data-editor).
 */
export const kvEditorStyles = css`
  :host {
    display: block;
  }

  .header-row {
    display: flex;
    font-size: 11px;
    font-weight: 500;
    color: var(--vscode-descriptionForeground);
    padding: 4px 8px;
    margin-bottom: 4px;
  }

  .col-check {
    width: 20px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .col-key {
    flex: 1;
    margin-right: 8px;
  }

  .col-value {
    flex: 1;
  }

  .col-action {
    width: 24px;
  }

  .row {
    display: flex;
    align-items: center;
    margin-bottom: 4px;
    padding: 0 8px;
    gap: 8px;
    position: relative;
  }

  input[type="checkbox"] {
    width: 14px;
    height: 14px;
    cursor: pointer;
    accent-color: var(--vscode-checkbox-background);
    margin: 0;
    padding: 0;
    flex: none;
  }

  .delete-btn {
    width: 24px;
    height: 24px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    border: none;
    color: var(--vscode-foreground);
    cursor: pointer;
    opacity: 0;
    border-radius: 3px;
    flex-shrink: 0;
  }

  .delete-btn:hover {
    background: var(--vscode-toolbar-hoverBackground);
    opacity: 1 !important;
  }

  .row:hover .delete-btn {
    opacity: 0.8;
  }

  .row:focus-within .delete-btn {
    opacity: 0.5;
  }

  .input-wrapper {
    position: relative;
    flex: 1;
    display: flex;
    min-width: 0;
  }

  .input-wrapper input[type="text"] {
    width: 100%;
  }

  lc-variable-autocomplete {
    position: absolute;
    top: 100%;
    left: 0;
    right: 0;
    margin-top: 4px;
  }
`;
