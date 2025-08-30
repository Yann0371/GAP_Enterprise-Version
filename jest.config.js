module.exports = {
  roots: ["<rootDir>/src", "<rootDir>/tests"],
  testEnvironment: "node",
  transform: {
    "^.+\\.tsx?$": "ts-jest"
  },
  moduleFileExtensions: ["ts", "js", "json", "node"],
  coverageDirectory: "<rootDir>/coverage",
  collectCoverageFrom: [
    "src/**/*.ts",
    "!src/**/*.d.ts"
  ],
  testMatch: [
    "**/tests/**/*.test.(ts|js)"
  ],
  verbose: true
};
