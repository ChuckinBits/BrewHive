// A short link (brewhive.app/r/#…) opens its recipe in the app. What follows the # is the key that
// unlocks it. Browsers don't send that part to the server, and it goes on to the app the same way.
location.replace(new URL('../app/', location.href).href + '#/s/' + location.hash.slice(1));
