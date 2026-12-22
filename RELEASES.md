# Releases

The core (`@orbel/framework` on npm) and the skeleton (`orbelhq/node`) share the same major and minor numbers. They
follow [Semantic Versioning](https://semver.org); before 1.0, a minor version may break the API.

## Release a version

1. In a pull request to `0.x`, move the `Unreleased` section of `CHANGELOG.md` under the new version and its date, and
   set `version` in `package.json`.
2. Once it is merged and its CI is green, publish a GitHub release with a new tag `vX.Y.Z` on the merged commit. Mark a
   version such as `0.2.0-beta.1` as a pre-release: npm gives it the tag `next` instead of `latest`.
3. The workflow "Release" copies the section of `CHANGELOG.md` into the release, builds the package and publishes it.
4. Release the skeleton once its `package.json` requires the new core.

## Who can publish

npm trusts the file `release.yml` of this repository (trusted publishing), for `npm publish` only. No npm token is
stored, and the ruleset `tags.json` keeps the `v*` tags for the administrators.
