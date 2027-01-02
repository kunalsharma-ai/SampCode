/**
 * The switches for the whole application (ADR 0109), set from the Master Samp Console and kept in MongoDB. Every process
 * keeps a copy that ControlsService refreshes, so a check is synchronous and cheap. They stand above plans, organizations
 * and members, and are never written into them. Without a saved switch everything is as the server was set up.
 */
import { EventEmitter } from 'node:events';
import { config } from '../config';
import { ForbiddenException, ServiceUnavailableException } from '../http/errors';

export interface Switch {
  on: boolean;
  /** What people read. Empty: the words below. */
  message: string;
  /** When it last changed (ISO). Sessions from before then are over, where the switch signs people out. */
  at: string;
}
export type Switches = Record<string, Switch>;

const WORDS = {
  application: 'SampCode is closed at the moment. Please try again later.',
  maintenance: 'SampCode is under maintenance. Please try again later.',
  login: 'Signing in is switched off at the moment. Please try again later.',
  registration: 'Sign-up is disabled',
  'client-access': 'Access for clients is switched off at the moment. Please try again later.',
  'admin-access': 'Access for administrators is switched off at the moment. Please try again later.',
} as const;
type Worded = keyof typeof WORDS;

let saved: Switches = {};
const events = new EventEmitter().setMaxListeners(0);

export function setSwitches(next: Switches) {
  saved = next;
  events.emit('changed');
}
export function onSwitchChange(fn: () => void) {
  events.on('changed', fn);
  return () => void events.off('changed', fn);
}

/** The state before anyone used a switch: as the server was set up. */
const initial = (key: string) => (key === 'maintenance' ? false : key === 'registration' ? config().ALLOW_SIGNUP : true);
export const stateIn = (switches: Switches, key: string) => switches[key]?.on ?? initial(key);
export const isOn = (key: string) => stateIn(saved, key);
export const featureOpen = (feature: string) => isOn(`feature.${feature}`);
export const switchMessage = (key: Worded) => saved[key]?.message || WORDS[key];
/** Whether this switch changed after the session began, so that its people have to sign in again. */
export const changedSince = (key: string, sessionMs: number) => !!saved[key] && Date.parse(saved[key].at) >= sessionMs;

/** Jobs that send or call something outside may run. What waits stays where it is. */
export const mayRun = (feature?: string) => isOn('application') && (!feature || featureOpen(feature));

export const closedBody = (key: 'application' | 'maintenance') => ({
  message: switchMessage(key),
  code: key === 'application' ? 'APPLICATION_OFF' : 'MAINTENANCE',
  error: 'Service Unavailable',
  statusCode: 503,
});
export function assertNoMaintenance() {
  if (isOn('maintenance')) throw new ServiceUnavailableException(closedBody('maintenance'));
}
/** Before anything else on every way to sign in. */
export function assertLoginOpen() {
  assertNoMaintenance();
  if (!isOn('login')) throw new ForbiddenException({ message: switchMessage('login'), code: 'LOGIN_OFF' });
}
export const NOTICES_OFF = 'Notifications are switched off for the whole application (Master Console).';
export const FEATURE_OFF = 'This feature is switched off for everybody at the moment.';
