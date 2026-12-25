// Runs before every test. Git gives its hooks the repository that it works on, in the environment: a test that runs Git
// in a folder of its own would then change this repository.
import { execFileSync } from 'node:child_process';

execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' })
  .split('\n')
  .filter(Boolean)
  .forEach((name) => Reflect.deleteProperty(process.env, name));
