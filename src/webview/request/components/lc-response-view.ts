/**
 * Response View Component
 * Displays formatted response body with syntax highlighting
 */

import { html, css } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { LcBaseElement } from '../../shared/base-element.js';
import { html_beautify } from 'js-beautify';
import '../../shared/lc-code-editor.js';
import '../../shared/lc-empty-state.js';

const AUTO_FORMAT_LIMIT_BYTES = 1_000_000;

@customElement('lc-response-view')
export class LcResponseView extends LcBaseElement {
  @property({ type: String }) body = '';
  @property({ type: String }) contentType = 'text/plain';
  @property({ type: Boolean }) loading = false;

  @state() private formattedBody = '';
  @state() private viewMode: 'pretty' | 'raw' = 'pretty';
  @state() private autoFormatSkipped = false;
  @state() private bodySizeBytes = 0;
  @state() private copied = false;
  private copiedTimer?: ReturnType<typeof setTimeout>;

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-height: 0;
    }

    .response-view {
      position: relative;
      flex: 1;
      display: flex;
      flex-direction: column;
      height: 100%;
      min-height: 0;
    }

    .editor-container {
      position: relative;
      flex: 1;
      display: flex;
      flex-direction: column;
      min-height: 0;
    }

    lc-code-editor {
      flex: 1;
      min-height: 0;
    }

    .loading-overlay {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      bottom: 0;
      background: var(--vscode-editor-background);
      opacity: 0.9;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 12px;
      z-index: 10;
    }

    .spinner {
      width: 22px;
      height: 22px;
      border: 2px solid var(--vscode-foreground);
      border-top-color: transparent;
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
      opacity: 0.6;
    }

    @keyframes spin {
      to { transform: rotate(360deg); }
    }

    .loading-label {
      font-size: 12px;
      color: var(--vscode-descriptionForeground);
    }

    .cancel-btn {
      padding: 6px 16px;
      background: var(--vscode-button-secondaryBackground);
      color: var(--vscode-button-secondaryForeground);
      border: 1px solid var(--vscode-button-border, transparent);
      border-radius: 2px;
      font-size: 12px;
      cursor: pointer;
      margin-top: 4px;
    }

    .cancel-btn:hover {
      background: var(--vscode-button-secondaryHoverBackground);
    }

    .toolbar-floating {
      position: absolute;
      top: 8px;
      right: 16px;
      z-index: 5;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 3px;
      background: var(--vscode-editorWidget-background, var(--vscode-editor-background));
      border: 1px solid var(--vscode-editorWidget-border, var(--vscode-panel-border));
      border-radius: 4px;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);
      backdrop-filter: blur(8px);
    }

    .toolbar-btn {
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 3px 9px;
      background: transparent;
      color: var(--vscode-foreground);
      border: none;
      border-radius: 3px;
      font-size: 11px;
      cursor: pointer;
      transition: background 0.15s, color 0.15s;
    }

    .toolbar-btn:hover {
      background: var(--vscode-toolbar-hoverBackground, rgba(128, 128, 128, 0.18));
    }

    .toolbar-group {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding-right: 4px;
      border-right: 1px solid var(--vscode-editorWidget-border, var(--vscode-panel-border));
    }

    .toolbar-btn.active {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
    }

    .toolbar-btn.active:hover {
      background: var(--vscode-button-hoverBackground);
    }

    .copy-btn {
      width: 24px;
      height: 22px;
      padding: 0;
      justify-content: center;
    }

    .copy-btn.copied {
      color: var(--vscode-testing-iconPassed, #3fb950);
    }

    .copy-btn svg {
      width: 13px;
      height: 13px;
      flex-shrink: 0;
    }

    .large-response-note {
      padding: 5px 12px;
      font-size: 11.5px;
      color: var(--vscode-descriptionForeground);
      background: var(--vscode-editorWidget-background);
      border-bottom: 1px solid var(--vscode-panel-border);
      flex-shrink: 0;
    }
  `;

  private get language(): string {
    if (!this.body) { return 'plaintext'; }

    if (this.contentType.includes('json') || this.body.trim().startsWith('{') || this.body.trim().startsWith('[')) {
      return 'json';
    }

    if (this.contentType.includes('xml') || this.contentType.includes('html')) {
      return 'html';
    }

    if (this.contentType.includes('yaml') || this.contentType.includes('yml')) {
      return 'yaml';
    }

    return 'plaintext';
  }

  updated(changedProperties: Map<string | number | symbol, unknown>) {
    super.updated(changedProperties);
    if (changedProperties.has('body') || changedProperties.has('contentType')) {
      this.bodySizeBytes = this.body ? this.estimateByteSize(this.body) : 0;
      if (this.body && this.bodySizeBytes > AUTO_FORMAT_LIMIT_BYTES) {
        this.autoFormatSkipped = true;
        this.formattedBody = '';
        this.viewMode = 'raw';
      } else {
        this.autoFormatSkipped = false;
        this.formattedBody = this.formatBody(this.body);
        this.viewMode = 'pretty';
      }
    }
  }

  private estimateByteSize(text: string): number {
    // Fast path: avoid encoding massive strings if char count already exceeds limit
    if (text.length > AUTO_FORMAT_LIMIT_BYTES) {
      return text.length;
    }
    return new TextEncoder().encode(text).length;
  }

  private formatSizeMb(bytes: number): string {
    return `${(bytes / 1_000_000).toFixed(2)} MB`;
  }

  private get displayedBody(): string {
    if (this.viewMode === 'raw') {
      return this.body;
    }
    return this.formattedBody || this.body;
  }

  private get canFormat(): boolean {
    return this.language === 'json' || this.language === 'html';
  }

  private formatBody(text: string): string {
    if (!text) { return text; }

    const lang = this.language;

    if (lang === 'json') {
      try {
        return JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        return text;
      }
    }

    if (lang === 'html') {
      try {
        return html_beautify(text, { indent_size: 2, wrap_line_length: 0 });
      } catch {
        return text;
      }
    }

    return text;
  }

  private handleCancel() {
    this.dispatchEvent(new CustomEvent('cancel-request', { bubbles: true, composed: true }));
  }

  private setViewMode(mode: 'pretty' | 'raw') {
    if (mode === 'pretty' && !this.formattedBody && this.body) {
      this.formattedBody = this.formatBody(this.body);
      this.autoFormatSkipped = false;
    }
    this.viewMode = mode;
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this.copiedTimer) {
      clearTimeout(this.copiedTimer);
    }
  }

  private async copyBody() {
    try {
      await navigator.clipboard.writeText(this.displayedBody);
      this.copied = true;
      if (this.copiedTimer) {
        clearTimeout(this.copiedTimer);
      }
      this.copiedTimer = setTimeout(() => {
        this.copied = false;
      }, 1500);
    } catch {
      // Silently fail for copy operations
    }
  }

  render() {
    return html`
      <div class="response-view">
        ${this.loading ? html`
          <div class="loading-overlay">
            <div class="spinner"></div>
            <div class="loading-label">Sending request…</div>
            <button class="cancel-btn" @click=${this.handleCancel}>Cancel</button>
          </div>
        ` : ''}

        ${this.body ? html`
          ${this.autoFormatSkipped && this.canFormat ? html`
            <div class="large-response-note">
              Large response (${this.formatSizeMb(this.bodySizeBytes)}) — showing raw. Click Pretty to format.
            </div>
          ` : ''}

          <div class="editor-container">
            <div class="toolbar-floating">
              ${this.canFormat ? html`
                <div class="toolbar-group" role="group" aria-label="Response view mode">
                  <button
                    type="button"
                    class="toolbar-btn ${this.viewMode === 'pretty' ? 'active' : ''}"
                    @click=${() => this.setViewMode('pretty')}
                    title="Formatted response"
                  >
                    Pretty
                  </button>
                  <button
                    type="button"
                    class="toolbar-btn ${this.viewMode === 'raw' ? 'active' : ''}"
                    @click=${() => this.setViewMode('raw')}
                    title="Raw response"
                  >
                    Raw
                  </button>
                </div>
              ` : ''}
              <button
                type="button"
                class="toolbar-btn copy-btn ${this.copied ? 'copied' : ''}"
                @click=${this.copyBody}
                title=${this.copied ? 'Copied' : 'Copy Response Body'}
                aria-label=${this.copied ? 'Copied' : 'Copy response body'}
              >
                ${this.copied ? html`
                  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M3.5 8.5L6.5 11.5L12.5 4.5" />
                  </svg>
                ` : html`
                  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
                    <path d="M10.5 5.5V3.5A1.5 1.5 0 0 0 9 2H3.5A1.5 1.5 0 0 0 2 3.5V9a1.5 1.5 0 0 0 1.5 1.5h2" />
                  </svg>
                `}
              </button>
            </div>

            <lc-code-editor
              .value=${this.displayedBody}
              .language=${this.viewMode === 'raw' ? 'plaintext' : this.language}
              .readOnly=${true}
              .wordWrap=${true}
              .minimap=${false}
            ></lc-code-editor>
          </div>
        ` : html`
          <lc-empty-state
            icon="send"
            title="No response yet"
            description="Hit Send or press Enter to execute your request."
          ></lc-empty-state>
        `}
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'lc-response-view': LcResponseView;
  }
}
