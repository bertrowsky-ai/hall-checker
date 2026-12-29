const fs = require('fs');
const path = require('path');

const root = __dirname;
const src = path.join(root, 'src');
const scriptOrder = [
  'datetime.js',
  'facilities.js',
  'availability.js',
  'cache.js',
  'recurrence.js',
  'optimizer.js',
  'demo.js',
  'booking.js',
  'app.js'
];

const scripts = scriptOrder.map(name => fs.readFileSync(path.join(src, name), 'utf8')).join('\n\n');
const styles = fs.readFileSync(path.join(src, 'styles.css'), 'utf8');
const template = fs.readFileSync(path.join(root, 'template.html'), 'utf8');
const output = template.replace('/*__STYLES__*/', styles).replace('/*__SCRIPTS__*/', scripts);
fs.writeFileSync(path.join(root, 'index.html'), output, 'utf8');
console.log(`Built ${path.join(root, 'index.html')} (${Buffer.byteLength(output)} bytes)`);
