import { runBuild, runDeploy } from '../src/deploy';

async function main() {
  console.log('=== Test Build ===');
  const buildResult = runBuild();
  console.log('Build success:', buildResult.success);
  console.log('Build output tail:', buildResult.output.slice(-500));
  if (!buildResult.success) {
    console.log('Build error:', buildResult.error);
  }

  if (buildResult.success) {
    console.log('\n=== Test Deploy (dry-run simulado) ===');
    const deployResult = await runDeploy([]);
    console.log('Deploy success:', deployResult.success);
    console.log('Deploy output:', deployResult.output);
    console.log('Deploy error:', deployResult.error);
  }
}

main().catch(console.error);
