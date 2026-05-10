# BalonPie Sync (MVP)

Extension de Chrome (Manifest V3) para sincronizar audio de YouTube con video de FLOW.

## Que hace hoy

- Detecta automaticamente una pestaña de FLOW y una de YouTube.
- Te deja seleccionar el rectangulo del timer (ROI) en cada pestaña una sola vez.
- Captura 5 segundos de cada pestaña y aplica OCR local del timer.
- Calcula cual esta adelantada y pausa esa pestaña el tiempo necesario.
- Reproduce automaticamente al terminar la pausa.

## Como cargar en Chrome

1. Abri `chrome://extensions`.
2. Activa `Developer mode`.
3. Click en `Load unpacked`.
4. Selecciona esta carpeta del proyecto.

## Uso

1. Abri FLOW y YouTube con el partido.
2. Click en la extension.
3. `1) Detectar pestañas`.
4. `2) Seleccionar timer (ROI)` y dibuja el rectangulo del reloj en FLOW y luego YouTube.
5. `3) Sincronizar ahora`.

## Nota importante de precision

- Pediste umbral de 50 ms. Con OCR de timer visual (normalmente con precision en segundos), esa precision no siempre es alcanzable en la practica.
- Aun asi, el sistema calcula con varias muestras y mediana robusta para minimizar ruido de OCR.
- Si queres precision sub-100 ms real, en una iteracion futura conviene sumar sincronizacion por audio fingerprint (ademas de OCR).

## Limitaciones del MVP

- El ajuste continuo cada 30 segundos no esta activo todavia (solo sincroniza al iniciar, como pediste).
- Si el timer no se ve claro, el OCR puede fallar.
- Durante el muestreo conviene no cerrar/cambiar agresivamente las pestañas.