// Where the polls backend lives. Set `live` to the workers.dev address that
// `npm run deploy` prints (see backend/README.md).
const live = "https://sbassbear-polls.sbassbear-polls.workers.dev";
export const API = ["127.0.0.1", "localhost"].includes(location.hostname) ? "http://127.0.0.1:8787" : live;
