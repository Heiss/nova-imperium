// „Optionen“: the shared connections (#540); the data is in
// logic/options/shared-connections.ts.
import { sharedConnectionPart } from '../../logic/options/shared-connections.ts';
import SharedConnectionBox from './SharedConnectionBox.svelte';
import { optionBox } from './contract.ts';

export const optionBoxes = [
  optionBox({
    ['key']: 'sharedConnections',
    order: 125,
    section: 'account',
    component: SharedConnectionBox,
    data: sharedConnectionPart,
  }),
];
