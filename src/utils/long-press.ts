export interface LongPressClickGuard {
  arm: () => void;
  disarm: () => void;
  consume: () => boolean;
}

export function createLongPressClickGuard(): LongPressClickGuard {
  let armed = false;

  return {
    arm() {
      armed = true;
    },
    disarm() {
      armed = false;
    },
    consume() {
      if (!armed) return false;

      armed = false;
      return true;
    },
  };
}
