import { PeopleList } from '../pessoas/Users';
import type { ScreenProps } from '../registry';

export function Students({ q }: ScreenProps) {
  return <PeopleList q={q} students={true} />;
}
