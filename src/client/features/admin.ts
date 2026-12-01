// The handlers of the admin page: the tabs, the invitations (inviting,
// copying the link, revoking), the servermessage, the Endzeit (F15, #214) and
// the settings of the universe. The panels that fill themselves from the
// server are components with their state in logic/admin-panels.svelte.ts; the
// page is views/admin.ts (#118, bundle 7).
import { $, setById, val } from '../dom.ts';
import { ADMIN_TABS, type AdminTab } from '../logic/admin.ts';
import { adminForm } from '../logic/admin-form.svelte.ts';
import { universeWrong } from '../logic/admin-groups.svelte.ts';
import { showWrong } from './admin-groups.ts';
import {
  adminTabKey,
  bindAdminPanel,
  forgetAdminPanel,
  openAdminTab,
  refreshInvitations,
} from '../logic/admin-panels.svelte.ts';
import { endzeitNote } from '../logic/endzeit.ts';
import {
  bindGithubReport,
  finishGithubReport,
} from '../logic/github-report.svelte.ts';
import { settingsFrom } from '../logic/game.ts';
import {
  draftOwner,
  draftsOf,
  forgetDrafts,
  newDraft,
  typed,
} from '../logic/settings-draft.ts';
import { client } from '../logic/state.svelte.ts';
import type { GameState } from '../logic/types.ts';
import { downloadErrors } from '../download.ts';
import { endzeitDialog } from '../views/admin.ts';
import type { ClientCtx, ClientFeature } from './contract.ts';

const draft = newDraft();

/** The account and round of the shown state: a draft belongs to both. */
const ownerOf = (): string => draftOwner(client.game!);

/**
 * The account and round whose settings the page shows, as of the last
 * render. A field typed into belongs to them: a new round draws the rows
 * anew, and the browser reports the change of the removed field while the
 * state is already the new round's (review of #347). Empty before the first
 * render of the page: then the field belongs to the state.
 */
let shownOwner = '';

/** The setting a field of the form is for, and the value the server has. */
function settingOf(
  target: EventTarget | null,
): { key: string; saved: string } | null {
  const key = (target as HTMLElement | null)?.dataset?.setting;
  if (!key || !client.game?.admin) return null;
  const saved = (client.game.cfg as unknown as Record<string, unknown>)[key];
  return { key, saved: String(saved) };
}

/**
 * An admin call of the page: the state it answers with is taken over, its
 * message shown (an error when the mail did not go out). Null after a refusal,
 * which is shown as a note.
 */
async function adminCall(
  { api, apply, toast }: ClientCtx,
  url: string,
  body: object,
): Promise<Record<string, unknown> | null> {
  try {
    const j = await api(url, body);
    apply(j.state as GameState);
    if (j.msg) toast(String(j.msg), j.mailed === false);
    return j;
  } catch (e) {
    toast((e as Error).message, e as Error);
    return null;
  }
}

let announcementPending = false;

/** The forms of the page: inviting someone and the message to all players. */
const adminForms = (ctx: ClientCtx): Record<string, () => unknown> => ({
  inviteform: async () => {
    const j = await adminCall(ctx, '/api/admin/invite', {
      email: val('#inv_email').trim(),
    });
    if (!j) return;
    client.ui.lastLink = String(j.link);
    ctx.render(true);
    refreshInvitations();
  },
  announceform: async () => {
    if (
      announcementPending ||
      !window.confirm('Servernachricht an alle Spieler senden?')
    )
      return;
    announcementPending = true;
    try {
      const result = await ctx.api('/api/admin/announce', {
        message: val('#announce-text'),
      });
      adminForm.announce = '';
      ctx.toast(
        `Servernachricht für ${Number(result.recipients)} Spieler veröffentlicht.`,
      );
    } catch (error) {
      ctx.toast((error as Error).message, error as Error);
    } finally {
      announcementPending = false;
    }
  },
});

/** What the admin types into the settings is remembered over a redraw. */
function watchDrafts(): void {
  const edited = (e: Event): void => {
    const field = settingOf(e.target);
    if (field)
      typed(
        draft,
        shownOwner || ownerOf(),
        field.key,
        (e.target as HTMLInputElement).value,
        field.saved,
      );
  };
  document.addEventListener('input', edited);
  document.addEventListener('change', edited);
}

export const clientFeature = {
  forms: adminForms,
  listen: (ctx) => {
    bindAdminPanel({
      api: ctx.api,
      signedOut: ctx.signedOut,
      download: (body) => downloadErrors(body, ctx.signedOut),
      toast: (msg) => ctx.toast(msg),
    });
    bindGithubReport({
      api: ctx.api,
      toast: (msg) => ctx.toast(msg),
      go: (url) => location.assign(url),
    });
    // The return from GitHub after „Mit GitHub verbinden“ (#549): the code
    // leaves the address at once.
    void finishGithubReport(globalThis.location?.search ?? '', () =>
      history.replaceState(null, '', location.pathname),
    );
    document.addEventListener('keydown', adminTabKey);
    watchDrafts();
  },
  acts: (ctx) => {
    const { act, modal, toast } = ctx;
    return {
      adminTab: (d) => {
        if (d.tab && Object.hasOwn(ADMIN_TABS, d.tab))
          openAdminTab(d.tab as AdminTab);
      },
      revoke: async (d) => {
        if (await adminCall(ctx, '/api/admin/revoke', { id: d.id }))
          refreshInvitations();
      },
      endzeit: () => modal(endzeitDialog(client.game!.admin!.endzeit.minutes)),
      doEndzeit: () => {
        const minutes = val('#endzeit-minutes');
        // The check of the server (F15, #214): a refusal without a request.
        const note = endzeitNote(client.game!.admin!.endzeit.done, minutes);
        modal('');
        return note ? toast(note, true) : act('endzeit', { minutes });
      },
      // A refusal keeps what was typed; a saved form shows the server again.
      saveSettings: async () => {
        const keys = client.game!.admin!.specs.map((x) => x.key);
        const settings = settingsFrom(keys, (k) => val(`#set_${k}`));
        // A value the server will refuse: its group unfolds and its field
        // takes the focus (#357); the server still words the refusal.
        showWrong('universe', universeWrong(settings));
        const saved = await act('settings', { settings });
        if (saved) forgetDrafts(draft);
        return saved;
      },
      copyLink: async () => {
        const input = $<HTMLInputElement>('#inv_link');
        if (!input) return;
        input.select();
        try {
          await navigator.clipboard.writeText(input.value);
          toast('Link kopiert.');
        } catch {
          toast('Bitte den markierten Link selbst kopieren.', true);
        }
      },
    };
  },
  // The fields do not keep their value over a redraw; what the admin typed
  // and has not saved goes back into them (logic/settings-draft.ts).
  afterRender: () => {
    // The panels are kept only while the admin stays on the page.
    if (client.ui.view !== 'admin' || !client.game?.me.admin)
      forgetAdminPanel();
    if (!client.game?.admin) return;
    shownOwner = ownerOf();
    for (const [key, value] of draftsOf(draft, shownOwner)) {
      setById(`set_${key}`, value);
    }
  },
} satisfies ClientFeature;
