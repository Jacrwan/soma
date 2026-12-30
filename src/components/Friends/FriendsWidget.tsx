import { Link } from 'react-router-dom';
import { studyLine, useFriends, type Home } from '../../lib/friends';
import dash from '../DashboardV2/DashboardV2.module.css';
import FriendRow from './FriendRow';
import styles from './Friends.module.css';

/** The Friends online widget: who is studying right now, on what and for how long. */
export default function FriendsWidget({ userId }: { userId: string }) {
  const state = useFriends(userId, true);
  const home = typeof state === 'object' ? state.home : null;
  return (
    <section className={dash.widgetCard} aria-labelledby="w-friends">
      <div className={dash.sectionHeading}>
        <h2 id="w-friends">Friends online</h2>
        {home && <Link to={home.asks.length || !home.me ? '/friends' : '/friends?add'}>{home.asks.length ? `${home.asks.length} request${home.asks.length === 1 ? '' : 's'}` : home.me ? 'Add' : 'Set up'}</Link>}
      </div>
      {home && typeof state === 'object' ? <Body home={home} at={state.at} /> : <p className={dash.description} role="status">{state === 'loading' ? 'Loading…' : state === 'closed' ? 'Friends isn’t open yet.' : 'Couldn’t load your friends. It tries again in a minute.'}</p>}
    </section>
  );
}

function Body({ home, at }: { home: Home; at: number }) {
  const on = home.friends.filter(f => f.studying), off = home.friends.length - on.length;
  if (!home.me) return <p className={dash.description}>Pick a username to see when your friends are studying.</p>;
  if (!home.friends.length) return <p className={dash.description}>Add a friend and you’ll see here when they’re studying.</p>;
  if (!on.length) return <p className={dash.description}>{off === 1 ? 'Your friend isn’t' : `None of your ${off} friends are`} studying right now.</p>;
  return (
    <ul className={styles.online}>
      {on.map(f => <li key={f.username}><FriendRow person={f} line={studyLine(f, at)} on /></li>)}
    </ul>
  );
}
