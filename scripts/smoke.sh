#!/usr/bin/env bash
# Смоук-тесты API (Часть 2, п. 4). Сервер должен быть запущен: pnpm start
# Другой порт: BASE=http://localhost:3123 bash scripts/smoke.sh
BASE=${BASE:-http://localhost:3000}
PASS=0; FAIL=0

if ! curl -s -o /dev/null --max-time 2 "$BASE/health"; then
  echo "Сервер недоступен на $BASE — запустите его: pnpm start"
  exit 1
fi

check() { # check <описание> <ожидаемый статус> <фактический статус>
  if [ "$2" = "$3" ]; then PASS=$((PASS+1)); echo "OK   $1 ($3)";
  else FAIL=$((FAIL+1)); echo "FAIL $1: ожидался $2, получен $3"; fi
}

req() { # req <method> <path> [body] [token] → печатает "<status> <body>"
  local method=$1 path=$2 body=${3:-} token=${4:-}
  local args=(-s -o /tmp/smoke-body.json -w "%{http_code}" -X "$method" "$BASE$path")
  [ -n "$body" ] && args+=(-H 'content-type: application/json' -d "$body")
  [ -n "$token" ] && args+=(-H "authorization: Bearer $token")
  local code; code=$(curl "${args[@]}")
  echo "$code $(cat /tmp/smoke-body.json)"
}

TODAY=$(date -u +%F)
SOON=$(date -u -v+2d +%F 2>/dev/null || date -u -d "+2 days" +%F)
LATER=$(date -u -v+40d +%F 2>/dev/null || date -u -d "+40 days" +%F)

echo "== Auth =="
R=$(req POST /auth/register '{"username":"alice","password":"secret123","name":"Alice"}')
check "ФТ-1 регистрация" 201 "${R%% *}"
TOKEN=$(echo "${R#* }" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
echo "${R#* }" | grep -q passwordHash && check "ФТ-1 хэш не утекает" "нет" "УТЁК" || check "ФТ-1 хэш не утекает" "ok" "ok"

R=$(req POST /auth/register '{"username":"alice","password":"secret123"}')
check "ФТ-2 дубликат username → 409" 409 "${R%% *}"

R=$(req POST /auth/register '{"username":"bob","password":"short"}')
check "ФТ-3 слабый пароль → 400" 400 "${R%% *}"
R=$(req POST /auth/register '{"username":"bob","password":"abcdefgh"}')
check "ФТ-3 пароль без цифры → 400" 400 "${R%% *}"

R=$(req POST /auth/login '{"username":"alice","password":"wrong-pass1"}')
check "ФТ-5 неверный пароль → 401" 401 "${R%% *}"
MSG_WRONG_PASS=$(echo "${R#* }" | sed -n 's/.*"message":"\([^"]*\)".*/\1/p')
R=$(req POST /auth/login '{"username":"nobody","password":"secret123"}')
check "ФТ-5 несуществующий пользователь → 401" 401 "${R%% *}"
MSG_NO_USER=$(echo "${R#* }" | sed -n 's/.*"message":"\([^"]*\)".*/\1/p')
[ "$MSG_WRONG_PASS" = "$MSG_NO_USER" ] && check "ФТ-5 сообщения одинаковы" "ok" "ok" || check "ФТ-5 сообщения одинаковы" "ok" "РАЗНЫЕ"

R=$(req POST /auth/login '{"username":"alice","password":"secret123"}')
check "ФТ-4 логин" 200 "${R%% *}"
TOKEN=$(echo "${R#* }" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')

R=$(req GET /auth/me)
check "401 без токена" 401 "${R%% *}"
R=$(req GET /auth/me "" "$TOKEN")
check "ФТ-6 профиль" 200 "${R%% *}"

R=$(req PATCH /auth/me '{"name":"Alice Cooper"}' "$TOKEN")
check "ФТ-7 обновление name" 200 "${R%% *}"
echo "${R#* }" | grep -q 'Alice Cooper' && check "ФТ-7 name применился" "ok" "ok" || check "ФТ-7 name применился" "ok" "НЕТ"

echo "== Subscriptions =="
R=$(req POST /subscriptions '{"name":"Netflix","amount":799,"billingCycle":"monthly","nextBillingDate":"'"$SOON"'","category":"entertainment"}' "$TOKEN")
check "ФТ-9 создание → 201" 201 "${R%% *}"
SUB1=$(echo "${R#* }" | sed -n 's/.*"id":\([0-9]*\).*/\1/p')

R=$(req POST /subscriptions '{"name":"iCloud","amount":1200,"billingCycle":"yearly","nextBillingDate":"'"$LATER"'","category":"work"}' "$TOKEN")
SUB2=$(echo "${R#* }" | sed -n 's/.*"id":\([0-9]*\).*/\1/p')
check "ФТ-9 вторая подписка → 201" 201 "${R%% *}"

R=$(req POST /subscriptions '{"name":"Bad","amount":-5,"billingCycle":"monthly","nextBillingDate":"'"$TODAY"'"}' "$TOKEN")
check "ФТ-9 отрицательная сумма → 400" 400 "${R%% *}"
R=$(req POST /subscriptions '{"name":"Bad","amount":5,"billingCycle":"weekly","nextBillingDate":"'"$TODAY"'"}' "$TOKEN")
check "ФТ-9 неверный billingCycle → 400" 400 "${R%% *}"
R=$(req POST /subscriptions '{"name":"Bad","amount":5,"billingCycle":"monthly","nextBillingDate":"2025-13-40"}' "$TOKEN")
check "ФТ-9 невалидная дата → 400" 400 "${R%% *}"

R=$(req GET /subscriptions "" "$TOKEN")
check "ФТ-10 список" 200 "${R%% *}"
R=$(req GET "/subscriptions?category=work" "" "$TOKEN")
echo "${R#* }" | grep -q iCloud && ! echo "${R#* }" | grep -q Netflix && check "ФТ-10 фильтр category" "ok" "ok" || check "ФТ-10 фильтр category" "ok" "НЕТ"
R=$(req GET "/subscriptions?isActive=false" "" "$TOKEN")
echo "${R#* }" | grep -q '\[\]' && check "ФТ-10 фильтр isActive=false → пусто" "ok" "ok" || check "ФТ-10 фильтр isActive=false → пусто" "ok" "НЕТ"

R=$(req GET "/subscriptions/$SUB1" "" "$TOKEN")
check "ФТ-11 своя подписка" 200 "${R%% *}"
R=$(req GET "/subscriptions/9999" "" "$TOKEN")
check "ФТ-11 несуществующая → 404" 404 "${R%% *}"

R=$(req PATCH "/subscriptions/$SUB2" '{"isActive":false}' "$TOKEN")
check "ФТ-12 PATCH" 200 "${R%% *}"

R=$(req GET "/subscriptions/upcoming?days=3" "" "$TOKEN")
echo "${R#* }" | grep -q Netflix && ! echo "${R#* }" | grep -q iCloud && check "ФТ-14 upcoming (только активная и ближняя)" "ok" "ok" || check "ФТ-14 upcoming (только активная и ближняя)" "ok" "НЕТ: ${R#* }"

echo "== Analytics =="
R=$(req GET /analytics/summary "" "$TOKEN")
check "ФТ-15 summary" 200 "${R%% *}"
# Netflix 799/мес активна; iCloud 1200/год неактивна → monthlyTotal = 799
echo "${R#* }" | grep -q '"monthlyTotal":799' && check "ФТ-16 неактивные не учитываются" "ok" "ok" || check "ФТ-16 неактивные не учитываются" "ok" "НЕТ: ${R#* }"

echo "== Изоляция пользователей =="
R=$(req POST /auth/register '{"username":"carol","password":"secret123"}')
TOKEN2=$(echo "${R#* }" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
R=$(req GET "/subscriptions/$SUB1" "" "$TOKEN2")
check "ФТ-11/17 чужая подписка → 404" 404 "${R%% *}"
R=$(req GET /analytics/summary "" "$TOKEN2")
echo "${R#* }" | grep -q '"monthlyTotal":0' && check "ФТ-17 чужие данные не попадают в сводку" "ok" "ok" || check "ФТ-17 чужие данные не попадают в сводку" "ok" "НЕТ: ${R#* }"
R=$(req PATCH /auth/me '{"username":"alice"}' "$TOKEN2")
check "ФТ-7 дубликат username → 409" 409 "${R%% *}"

echo "== Удаление =="
R=$(req DELETE "/subscriptions/$SUB2" "" "$TOKEN")
check "ФТ-13 удаление → 204" 204 "${R%% *}"
R=$(req GET "/subscriptions/$SUB2" "" "$TOKEN")
check "ФТ-13 удалённая → 404" 404 "${R%% *}"
R=$(req DELETE /auth/me "" "$TOKEN2")
check "ФТ-8 удаление аккаунта → 204" 204 "${R%% *}"
R=$(req POST /auth/login '{"username":"carol","password":"secret123"}')
check "ФТ-8 вход после удаления → 401" 401 "${R%% *}"

echo "== Прочее =="
R=$(req GET /docs/json)
check "OpenAPI спецификация" 200 "${R%% *}"
curl -s -o /dev/null -D /tmp/smoke-headers.txt "$BASE/health"
grep -qi 'x-content-type-options: nosniff' /tmp/smoke-headers.txt && check "НТ-13 security headers" "ok" "ok" || check "НТ-13 security headers" "ok" "НЕТ"

echo
echo "ИТОГО: $PASS пройдено, $FAIL упало"
exit $FAIL
