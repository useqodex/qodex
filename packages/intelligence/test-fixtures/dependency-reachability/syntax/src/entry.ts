const feature = require("./re-export");
const vulnerable = require("@vulnerable/kit");
import("./lazy").then((module) => module.load());

export { feature, vulnerable };
