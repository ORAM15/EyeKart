const designTokens = require('./assets/js/eyekart-tailwind-config');

module.exports = {
  ...designTokens,
  content: ['./Stitch/**/code.html', './assets/js/*.js'],
  plugins: [require('@tailwindcss/forms')({ strategy: 'class' }), require('@tailwindcss/container-queries')]
};
