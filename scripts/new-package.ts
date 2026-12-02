/**
 * Creates a workspace package from `templates/<kind>/`: manifest (with its `r5n` block), build,
 * TypeScript and test configuration, a smoke test, a README, the changeset of its first release, a
 * size-limit entry and the product's docs folder. It never overwrites anything and prints the steps
 * it cannot do itself.
 *
 *   bun run new-package -- --product calendar --kind react-native --name react-native-calendar \
 *     [--scope @r5n] [--description "..."] [--dry-run]
 *
 *   --product      product id, lower-case kebab-case; the folder is packages/<product>-<role>
 *                  with role core (headless), react or react-native
 *   --kind         headless | react | react-native
 *   --name         npm name, without scope (or a full @scope/name)
 *   --scope        npm scope, for example @r5n
 *   --description  one line for package.json and the README (default: derived from the kind)
 *   --dry-run      print what would be created and change nothing
 */
import { runMain } from './lib/errors.ts';
import { applyPlan, type GenerationPlan, manualSteps, planGeneration } from './lib/generator.ts';
import { readNewPackageArgs } from './lib/new-package-args.ts';

const report = (plan: GenerationPlan, dryRun: boolean): void => {
  const { rendered } = plan;
  const verb = dryRun ? 'Would create' : 'Created';
  console.log(`${verb} ${rendered.directory} (${rendered.name}, kind ${rendered.kind}):`);
  for (const file of rendered.files) {
    console.log(`  ${file.path}`);
  }
  console.log(
    plan.docsExist
      ? `docs/${rendered.product}/ exists: its README is left untouched.`
      : `${verb} ${rendered.docs.path}`,
  );
  console.log(`${verb} ${rendered.changeset.path} (minor: the first release of ${rendered.name})`);
  if (plan.sizeLimitSource === undefined) {
    console.log('\nAdd this entry to .size-limit.mjs (it could not be appended automatically):\n');
    console.log(rendered.sizeLimit.source);
  } else {
    console.log(`${dryRun ? 'Would append' : 'Appended'} a size-limit entry to .size-limit.mjs`);
  }
};

runMain('New package', async () => {
  const parsed = readNewPackageArgs(process.argv.slice(2));
  if (parsed === undefined) {
    return;
  }
  const plan = planGeneration(parsed.input);
  if (!parsed.dryRun) {
    applyPlan(plan);
  }
  report(plan, parsed.dryRun);
  console.log(`\n${parsed.dryRun ? 'Dry run: nothing was written. ' : ''}Next steps (manual):`);
  manualSteps(plan).forEach((step, index) => {
    console.log(`  ${index + 1}. ${step}`);
  });
});
