import ui from '../shared/ui.module.css';
import { act, type Act } from './pose';
import styles from './Character.module.css';

const FACES: [Act, string][] = [['talk', 'Talk'], ['smile', 'Smile'], ['gasp', 'Surprised'], ['sad', 'Sad'], ['cry', 'Cry'], ['mad', 'Angry'], ['wink', 'Wink'], ['yawn', 'Yawn']];
/** Expressions at the press of a button. */
export default function Faces({ skip }: { skip?: Act }) {
  return <div className={styles.faces} role="group" aria-label="Pull a face">{FACES.map(([id, name]) => id !== skip && <button key={id} type="button" className={ui.btn} onClick={() => act(id)}>{name}</button>)}</div>;
}
