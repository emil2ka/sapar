/** Codes of the scanner and of rejected events → words. Pure: the caller passes the messages. */
import type { RelayText } from "@/i18n/relay";
import type { RejectReason } from "./incoming";
import type { FrameOutcome, RelayErrorCode } from "./relay-port";
import type { ScannerState } from "./scanner";

export function scannerLabel(state: ScannerState, t: RelayText): string | null {
  const labels: Record<ScannerState, string | null> = {
    idle: null,
    starting: t.stateStarting,
    scanning: t.stateScanning,
    paused: t.statePaused,
    denied: t.stateDenied,
    no_camera: t.stateNoCamera,
    busy: t.stateBusy,
    unsupported: t.stateUnsupported,
    failed: t.stateFailed,
  };
  return labels[state];
}

export function frameHint(outcome: FrameOutcome, t: RelayText): string | null {
  const labels: Record<FrameOutcome, string | null> = {
    added: null,
    duplicate: t.hintDuplicate,
    corrupted: t.hintCorrupted,
    not_relay: t.hintNotRelay,
  };
  return labels[outcome];
}

export function errorLabel(code: RelayErrorCode | "store", t: RelayText): string {
  const labels: Record<RelayErrorCode | "store", string> = {
    incomplete: t.errorDamaged,
    damaged: t.errorDamaged,
    invalid: t.errorInvalid,
    too_large: t.errorTooLarge,
    unsupported: t.errorUnsupported,
    store: t.errorStore,
  };
  return labels[code];
}

export function rejectedLines(rejected: Partial<Record<RejectReason, number>>, t: RelayText): string[] {
  const labels: Record<RejectReason, (n: number) => string> = {
    expired: t.rejectExpired,
    too_many_hops: t.rejectHops,
    own: t.rejectOwn,
    unknown_place: t.rejectPlace,
    demo_off: t.rejectDemo,
    bad_time: t.rejectTime,
    empty_text: t.rejectText,
  };
  return Object.entries(labels).flatMap(([reason, label]) => {
    const count = rejected[reason as RejectReason] ?? 0;
    return count > 0 ? [label(count)] : [];
  });
}
