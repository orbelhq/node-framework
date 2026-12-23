# Releases

The core (`@orbel/framework` on npm) and the skeleton (`orbelhq/node`) share the same major and minor numbers. They
follow [Semantic Versioning](https://semver.org); before 1.0, a minor version may break the API.

## Release a version

1. In a pull request to `0.x`, move the `Unreleased` section of `CHANGELOG.md` under the new version and its date, and
   set `version` in `package.json`.
2. Once it is merged and its CI is green, publish a GitHub release with a new tag `vX.Y.Z` on the merged commit. Mark a
   version such as `0.2.0-beta.1` as a pre-release.
3. The workflow "Release" copies the section of `CHANGELOG.md` into the release, builds the package and publishes it.
4. Release the skeleton once its `package.json` requires the new core.

## The tags on npm

`npm install @orbel/framework` installs the tag `latest`. Until a first stable version exists, the workflow gives `latest` to
each pre-release, and `next` stays on the last one that had it. From the first stable version, a pre-release gets `next`,
and `latest` stays on the last stable version.

The workflow only publishes: an owner of the package moves a tag by hand.

```bash
npm dist-tag add @orbel/framework@0.1.0-alpha.6 latest
npm dist-tag rm @orbel/framework next
```

## Who can publish

npm trusts the file `release.yml` of this repository (trusted publishing), for `npm publish` only. No npm token is
stored, and the ruleset `tags.json` keeps the `v*` tags for the administrators.
