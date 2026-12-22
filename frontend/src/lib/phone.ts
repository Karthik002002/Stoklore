/** A touch screen the shape of a phone, held either way. A narrow window on a laptop isn't one. */
export const isPhone = () =>
  matchMedia('(pointer: coarse) and (max-width: 640px), (pointer: coarse) and (max-height: 480px)').matches
