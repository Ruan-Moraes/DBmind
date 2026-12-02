module.exports = {
  'frontend/**/*.{js,ts,html,css,scss}': [
    'npm run lint --prefix frontend',
    'npm run format --prefix frontend'
  ],
  'backend/**/*.cs': () => 'dotnet format backend/DbMind.sln --verify-no-changes'
};
