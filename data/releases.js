// Featured releases in the "Listen" section, edited by hand.
//
// The first featured release is always your newest one on Apple Music, picked
// automatically. Below it come the releases listed in `pinned`, in that order.
// Use titles exactly as Apple Music shows them. Dates, covers and the Apple
// Music and Bandcamp buttons fill in by themselves.
//
// Spotify can't be looked up automatically, so its links go in `spotify`:
//
//   presave  The Countdown Page / pre-save link (open.spotify.com/prerelease/...).
//            Shown as "Pre-save on Spotify" until release day.
//   album    The album link (open.spotify.com/album/...), once it's out.
//
// On release day the button switches on its own: to `album` if you've added it,
// otherwise to your Spotify artist page, which lists the new release at the top.
// (A Countdown Page link doesn't turn into the album link after release.)

window.SBB_RELEASES = {
  pinned: ["Fever Dream Radio"],

  spotify: {
    "Game Grumps Remixes 6": {
      presave: "",
      album: "",
    },
    "Fever Dream Radio": {
      album: "https://open.spotify.com/album/1s7LGP4snwiqdfDWXwSrKP",
    },
  },
};
