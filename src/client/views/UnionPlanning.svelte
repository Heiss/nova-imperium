<script lang="ts">
  import type { FleetPage } from '../logic/fleet.ts';
  import UnionPlan from './UnionPlan.svelte';

  let { page }: { page: NonNullable<FleetPage['planning']> } = $props();
</script>

{#each page.data.plans as plan (plan.id)}
  <UnionPlan {page} {plan} />
{/each}
