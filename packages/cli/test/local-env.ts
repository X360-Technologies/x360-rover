const CI_MARKERS = [
  "CI",
  "GITHUB_ACTIONS",
  "GITLAB_CI",
  "TF_BUILD",
  "JENKINS_URL",
  "JENKINS_HOME",
  "BITBUCKET_BUILD_NUMBER",
  "CIRCLECI",
  "TRAVIS",
  "BUILDKITE",
  "CODEBUILD_BUILD_ID",
  "TEAMCITY_VERSION",
  "APPVEYOR",
  "bamboo_buildKey",
  "SYSTEM_TEAMFOUNDATIONCOLLECTIONURI",
  "BUILD_BUILDID",
  "HUDSON_URL",
];

/** Clear CI markers so a test run is treated as local. This does not change license obligations. */
export function localEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, ...extra };
  if (extra.CI) return env;
  for (const key of CI_MARKERS) delete env[key];
  return env;
}

export function clearCiMarkers(): void {
  for (const key of CI_MARKERS) delete process.env[key];
}
