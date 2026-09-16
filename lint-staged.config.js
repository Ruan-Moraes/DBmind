module.exports = {
  'frontend/**/*.{js,ts,html,css,scss}': [
    'npm run lint --prefix frontend',
    'npm run format --prefix frontend'
  ],
  'backend/**/*.java': () => 'mvn spotless:check -f backend/pom.xml'
};
