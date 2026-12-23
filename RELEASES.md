# Releases

The core (`@orbel/framework` on npm) and the skeleton (`orbelhq/node`) share the same major and minor numbers. They
follow [Semantic Versioning](https://semver.org).

## Version numbers

| Change          | What it holds                                        |
| --------------- | ---------------------------------------------------- |
| Patch (`1.2.3`) | Bug and security fixes only, never a breaking change |
| Minor (`1.3.0`) | New features, no breaking change of the public API   |
| Major (`2.0.0`) | Breaking changes                                     |

The public API is every name that an entry of `exports` in `package.json` gives, and the behaviour that its TSDoc
documents. Zod and Kysely are part of it: a version of one of them that breaks its API waits for a major version of Orbel.
The limits of `@orbel/framework/eslint` may refuse more code in a minor version, never in a patch.

## Branches

| Branch          | Role                                                     | Receives                                    |
| --------------- | -------------------------------------------------------- | ------------------------------------------- |
| `1.x` (default) | The current version: every 1.x release is tagged from it | Features, fixes, deprecations               |
| `main`          | The next major version                                   | Breaking changes planned for the next major |
| `0.x`           | The pre-releases, no longer supported                    | Nothing                                     |

## Support

| Line                      | Bug fixes           | Security fixes      |
| ------------------------- | ------------------- | ------------------- |
| 0.x                       | No longer supported | No longer supported |
| 1.x (released 2026-12-23) | Until 2028-06-23    | Until 2028-12-23    |
| Each next major           | 18 months           | 2 years             |

The supported Node.js version is the one of `engines` in `package.json`. A minor version may raise it.

## Deprecations

1. A public name or behaviour is deprecated in a minor release, never removed in it.
2. The deprecated name keeps working; its TSDoc tag `@deprecated` names the replacement.
3. The deprecation is listed in `CHANGELOG.md` and in the `UPGRADE.md` of the next major.
4. It is removed in the next major.

## Release a version

1. In a pull request to `1.x`, move the `Unreleased` section of `CHANGELOG.md` under the new version and its date, and
   set `version` in `package.json`.
2. Once it is merged and its CI is green, publish a GitHub release with a new tag `vX.Y.Z` on the merged commit. Mark a
   version such as `1.1.0-beta.1` as a pre-release.
3. The workflow "Release" copies the section of `CHANGELOG.md` into the release, builds the package and publishes it.
4. Release the skeleton once its `package.json` requires the new core.

## The tags on npm

`npm install @orbel/framework` installs the tag `latest`, which stays on the last stable version. A pre-release gets the
tag `next`.

The workflow only publishes: an owner of the package moves a tag by hand, such as `next` once its pre-release is stable.

```bash
npm dist-tag rm @orbel/framework next
```

## Who can publish

npm trusts the file `release.yml` of this repository (trusted publishing), for `npm publish` only. No npm token is
stored, and the ruleset `tags.json` keeps the `v*` tags for the administrators.
