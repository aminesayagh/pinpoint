// Pinpoint asks Linear only for what it doesn't have yet: the teams, and per team its projects,
// labels and members, are kept in Chrome's local storage until "Refresh from Linear" or a
// disconnect. The connected person and their picture are kept in the database (users).
import * as api from './api';
import { createKept } from '../kept';
import { validToken } from './oauth';
import { getBoard, getUser, saveUser } from '@/lib/db';
import { linearKept } from '@/lib/store';

const { kept, forget } = createKept(
  { get: () => linearKept.getValue(), set: (k) => linearKept.setValue(k) },
  async () => (await getBoard())?.connected_at,
);

export const getTeams = (token: string) => kept('teams', () => api.getTeams(token));
// "team:": lists kept under older keys lack the label groups and the members' usernames.
const optionsKey = (teamId: string) => `team:${teamId}`;
export const getTeamOptions = (token: string, teamId: string) =>
  kept(optionsKey(teamId), () => api.getTeamOptions(token, teamId));
/** The team's active members, to mention (UC-80). */
export const getMembers = (token: string, teamId: string) =>
  getTeamOptions(token, teamId).then((o) => o.members);
/**
 * The members for "@" in a comment box: kept, or asked only with a token at hand. A comment box
 * never refreshes the token: it can close before that is saved.
 */
export const keptMembers = (teamId: string) =>
  kept(optionsKey(teamId), async () => {
    const token = await validToken();
    if (!token) throw new Error('no token');
    return api.getTeamOptions(token, teamId);
  }).then((o) => o.members);

/** Everything kept is asked again next time (a settings file imported). */
export const forgetAll = () => forget();

/** A team's lists are asked again next time: Linear refused one of its values. */
export const forgetTeam = (teamId: string) => forget((key) => key.endsWith(`:${teamId}`));

/**
 * The picture itself, kept as a data URL: it shows at once and offline, and nothing asks for it
 * again. Its link stays when it can't be read (the image still shows from it).
 */
async function withPicture<U extends { avatar_url?: string }>(user: U): Promise<U> {
  const url = user.avatar_url;
  if (!url || url.startsWith('data:')) return user;
  try {
    const res = await fetch(url);
    if (!res.ok) return user;
    const blob = await res.blob();
    // As text, byte by byte: works in the background's worker too (no FileReader needed).
    let bin = '';
    for (const b of new Uint8Array(await blob.arrayBuffer())) bin += String.fromCharCode(b);
    const data = `data:${blob.type || 'image/png'};base64,${btoa(bin)}`;
    return { ...user, avatar_url: data };
  } catch {
    return user;
  }
}

let pictureTried = false; // once per page: an unreadable picture isn't fetched again and again
/**
 * The connected person: kept, or asked from Linear once when missing (local data cleared). Its
 * picture is made a file the first time. No token at hand (expired, disconnected): what is kept.
 */
export async function ensureUser() {
  const user = await getUser();
  if (user && (user.avatar_url?.startsWith('data:') || !user.avatar_url || pictureTried))
    return user;
  const token = await validToken();
  if (!user && !token) return;
  pictureTried = true;
  const next = await withPicture(user ?? (await api.getViewer(token!)));
  if (next !== user) await saveUser(next);
  return getUser();
}

/** "Refresh from Linear": everything kept is forgotten, then the person read again. */
export async function refreshFromLinear(token: string) {
  await forget();
  await saveUser(await withPicture(await api.getViewer(token)));
}
