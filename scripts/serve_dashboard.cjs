const fs = require('fs');
const path = require('path');
const express = require('express');
const { installDebtRefresh } = require('../src/server/debtRefresh');
const { installTradeRefresh } = require('../src/server/tradeRefresh');
const { installFdiRefresh } = require('../src/server/fdiRefresh');

const host = '127.0.0.1';
const port = Number(process.env.PORT || 3002);
const build = path.resolve(__dirname, '..', process.env.BUILD_PATH || 'build');
const index = path.join(build, 'index.html');

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT должен быть целым числом от 1 до 65535.');
}
if (!fs.existsSync(index)) {
  throw new Error('Файл ' + index + ' не найден. Выполните npm run build.');
}

const app = express();
app.disable('x-powered-by');
installDebtRefresh(app);
installTradeRefresh(app);
installFdiRefresh(app);
app.use(express.static(build));

app.listen(port, host, () => {
  console.log('Дашборд доступен по адресу http://' + host + ':' + port);
}).on('error', error => {
  if (error.code === 'EADDRINUSE') {
    console.error('Порт ' + port + ' занят. Закройте предыдущий сервер или задайте другой PORT.');
  } else {
    console.error(error.message);
  }
  process.exitCode = 1;
});
