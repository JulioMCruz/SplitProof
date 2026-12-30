import {writeFileSync} from "node:fs";

const revision = process.env.SPLITPROOF_REVISION || process.env.VERCEL_GIT_COMMIT_SHA;
if (revision) {
  if(!/^[a-f0-9]{40}$/.test(revision)) throw Error("Invalid Git revision");
  writeFileSync("dist/release.json", JSON.stringify({
    revision, source:"https://github.com/JulioMCruz/SplitProof/commit/"+revision
  })+"\n");
}
