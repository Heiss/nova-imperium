// The block of the error reports in the tab „Fehler“ (#549): hidden until the
// App is set up, the button to connect, and the state, the switch and the
// buttons of a connection.
import { render } from 'svelte/server';
import { afterEach, describe, expect, it } from 'vitest';
import { stripComments } from '../../test/markup.ts';
import { githubReport } from '../logic/github-report.svelte.ts';
import AdminGithub from './AdminGithub.svelte';

const html = () => stripComments(render(AdminGithub).body);

afterEach(() => {
  githubReport.status = null;
  githubReport.notice = null;
  githubReport.connecting = null;
});

describe('the block „Fehlerberichte an GitHub“ (#549)', () => {
  it('is not there until the App is set up', () => {
    expect(html()).toBe('');
    githubReport.status = { configured: false, connected: null, auto: false };
    expect(html()).toBe('');
  });

  it('offers to connect', () => {
    githubReport.status = { configured: true, connected: null, auto: false };
    const page = html();
    expect(page).toContain('Fehlerberichte an GitHub');
    expect(page).toContain('Nicht mit GitHub verbunden.');
    expect(page).toContain('Mit GitHub verbinden</button>');
    expect(page).not.toContain('Trennen');
  });

  it('shows the code to type on GitHub while connecting (device flow)', () => {
    githubReport.status = { configured: true, connected: null, auto: false };
    githubReport.connecting = {
      code: 'WDJB-MJHT',
      url: 'https://github.com/login/device',
      until: Date.UTC(2026, 11, 1, 9, 15),
    };
    const page = html();
    expect(page).toContain(
      'Gib auf GitHub diesen Code ein: <code data-admin="github-code">WDJB-MJHT</code>',
    );
    expect(page).toContain(
      '<a href="https://github.com/login/device" target="_blank" rel="noopener noreferrer">Code auf GitHub eingeben</a>',
    );
    expect(page).toMatch(/gültig bis .+\)/);
    expect(page).not.toContain('Mit GitHub verbinden</button>');
  });

  it('shows the connection, its switch and buttons, and a refusal', () => {
    githubReport.status = {
      configured: true,
      connected: { since: Date.UTC(2026, 11, 1, 9), by: 'Boss' },
      auto: true,
    };
    githubReport.notice = 'Abgelehnt.';
    const page = html();
    expect(page).toMatch(/Mit GitHub verbunden seit .+ von Boss\./);
    expect(page).toMatch(/id="github-auto"[^>]*checked/);
    expect(page).toContain('Fehler automatisch an GitHub melden');
    expect(page).toContain('Jetzt an GitHub melden</button>');
    expect(page).toContain('Trennen</button>');
    expect(page).toContain('Abgelehnt.');
    githubReport.status = {
      ...githubReport.status,
      connected: { since: 1, by: null },
      auto: false,
    };
    expect(html()).not.toContain(' von ');
    expect(html()).not.toMatch(/id="github-auto"[^>]*checked/);
  });
});
