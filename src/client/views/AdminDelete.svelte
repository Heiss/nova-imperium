<script lang="ts">
  // „Konto löschen“ of the open player record (#541; owner, 2026-11-30): the
  // same consequences as the player's own deletion; a reason is required and
  // the admin confirms by typing the player's name. Not shown for an admin,
  // whose account is managed on the server. Texts [V].
  import { lockedSubmit } from '../logic/act-lock.ts';
  import { deleteAccountOf, panels } from '../logic/admin-panels.svelte.ts';

  const record = $derived(panels.tab === 'players' ? panels.record : null);

  function remove(event: SubmitEvent): Promise<void> {
    const form = event.currentTarget as HTMLFormElement;
    return deleteAccountOf(Object.fromEntries(new FormData(form)));
  }
</script>

{#if record && !record.person.admin}
  <form
    data-admin="delete-account"
    class="flex"
    onsubmit={lockedSubmit(remove)}
  >
    <input type="hidden" name="player" value={record.person.id} />
    <label>Grund <input name="reason" maxlength="200" required /></label>
    <label
      >Name zur Bestätigung <input
        name="name"
        maxlength="40"
        autocomplete="off"
        required
      /></label
    >
    <button class="red" type="submit">Konto löschen</button>
  </form>
{/if}
