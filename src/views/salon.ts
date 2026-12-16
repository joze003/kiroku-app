import { isEva } from '../display';
import { YONEKI_SALONS, salonListHtml } from '../salons';

export function renderSalon(root: HTMLElement): void {
  root.innerHTML = salonListHtml(YONEKI_SALONS, isEva());
}
