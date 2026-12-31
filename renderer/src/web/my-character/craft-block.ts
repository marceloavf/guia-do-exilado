// Why an item of the character can't go to Craft. Pure.
import type { FollowItem } from '../../../../ipc/models';
import { slotKind } from '../builds/follow/follow-doll-layout';

export const isFlaskOrCharm = (item: Pick<FollowItem, 'slot'>): boolean => ['flask', 'charm'].includes(slotKind(item.slot));

// Text key of the reason; '' when the item can go.
export function craftBlock(item: Pick<FollowItem, 'slot' | 'rarity' | 'raw'>): string {
  if (isFlaskOrCharm(item)) return 'character.item.flask';
  if (String(item.rarity).toLowerCase() === 'unique') return 'character.item.unique';
  return item.raw ? '' : 'character.item.jewel';
}
