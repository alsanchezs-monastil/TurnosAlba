# Turnos Alba - Gestión

Aplicación web progresiva (**PWA instalable** en Android, iOS y ordenador) para la gestión de cuadrantes de enfermería con porcentaje de jornada configurable, control de jornada anual (con saldo arrastrado del año anterior) y gestión independiente de vacaciones y días de libre disposición para **Alba** y **Lucía**, sincronizada mediante **Netlify Blobs**.

## Novedades principales

- **Control de Jornada Anual y Saldo Año Anterior:**
  - Campo configurable en **Ajustes** para indicar las horas anuales objetivo de Alba y de Lucía, más el saldo arrastrado del año anterior (`+` horas que se deben del año anterior / `-` horas a favor).
  - Seguimiento detallado en **Recuento** con horas de **Alba**, horas de **Lucía** y **horas totales** frente al objetivo anual ajustado (siguiendo por defecto el criterio del Estatuto Marco de horas efectivas trabajadas, con selector en Ajustes por si se desea incluir V/LD).
- **Vacaciones y Libre Disposición separados para Alba y Lucía (incluidos Cierres):**
  - Pinceles y códigos independientes: `V.A.`, `LD.A`, `C.VA`, `C.LA` para Alba y `V.L.`, `LD.L`, `C.VL`, `C.LL` para Lucía.
  - 4 tarjetas desplegables en **Recuento** con días **Pendientes**, **Previstos** y **Disfrutados** y acceso directo al mes de cada fecha.
- **Instalable como App nativa (PWA) y sincronizada con Netlify Blobs.**
