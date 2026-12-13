import { PersonDetail } from '../pessoas/UserDetail';
import type { ScreenProps } from '../registry';

export function StudentDetail(props: ScreenProps) {
  return <PersonDetail {...props} students={true} />;
}
