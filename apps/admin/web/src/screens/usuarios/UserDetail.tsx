import { PersonDetail } from '../pessoas/UserDetail';
import type { ScreenProps } from '../registry';

export function UserDetail(props: ScreenProps) {
  return <PersonDetail {...props} students={false} />;
}
