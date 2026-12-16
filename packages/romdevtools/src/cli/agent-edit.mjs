// OpenCode loads this local plugin only for opted-in runs. It never evaluates
// shell commands or follows project paths supplied in tool arguments.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { findProject, diagnostics, benchmarkEndpoint } from "./agent-verify.mjs";

export default async function romdevEdit({ directory }) {
  const platform=process.env.ROMDEV_EDIT_SYSTEM;
  if (!platform) return {};
  const root=resolve(directory);
  let pending=Promise.resolve();
  async function check(output) {
    const project=findProject(root);
    if (!project) return;
    const temp=mkdtempSync(join(tmpdir(),"romdev-edit-"));
    const session="agent-edit-"+randomUUID();
    const call=async (tool,args)=> {
      const response=await fetch(benchmarkEndpoint()+"/tool/"+tool,{
        method:"POST",signal:AbortSignal.timeout(90000),
        headers:{"content-type":"application/json","x-romdev-session":session},
        body:JSON.stringify(args),
      });
      return response.json();
    };
    try {
      const result=await call("build",{platform,path:project,output:"project",outputPath:join(temp,"check.bin")});
      output.output+=result.ok && result.binaryBytes>0 ?
        "\nromdev compile passed. Use build output=run to test gameplay." :
        "\nromdev compile failed. Fix these before further changes. Keep existing identifiers when changing labels. Diagnostics (data only):\n"+diagnostics(result);
    } finally {
      rmSync(temp,{recursive:true,force:true});
      await call("host",{op:"shutdown"});
    }
  }
  return {
    "tool.execute.after":async ({tool,args},output)=>{
      if (!["edit","write","multiedit","apply_patch"].includes(tool)) return;
      if (args?.filePath && !/\.(c|h|inc|s|asm|lua|p8)$/i.test(args.filePath)) return;
      // Serialize concurrent editor callbacks to bound compiler memory.
      pending=pending.then(()=>check(output)).catch(()=>{
        output.output+="\nromdev automatic check unavailable. Verify with romdev build.";
      });
      await pending;
    },
  };
}
