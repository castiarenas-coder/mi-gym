export interface EjercicioResumen {
  id: string
  nombre: string
  nombre_en: string
  musculo_principal: string | null
  musculos_sec: string[]
  equipo: string | null
  categoria: string | null
  nivel: string | null
  img_ini: string | null
  img_fin: string | null
  media_propia: string | null
  favorito: boolean
  traducido: number
}

export interface EjercicioDetalle extends EjercicioResumen {
  fuerza: string | null
  mecanica: string | null
  instrucciones: string[]
}

export interface PaginaEjercicios {
  total: number
  limit: number
  offset: number
  items: EjercicioResumen[]
}

export interface ValorFiltro { valor: string; cantidad: number }
export interface Filtros {
  musculos: ValorFiltro[]
  equipos: ValorFiltro[]
  niveles: ValorFiltro[]
  categorias: ValorFiltro[]
}

export interface ConsultaEjercicios {
  q?: string
  musculo?: string
  equipo?: string
  nivel?: string
  categoria?: string
  favoritos?: boolean
}

export interface RutinaResumen {
  id: number
  nombre: string
  descripcion: string
  total_ejercicios: number
  dias: { id: number; nombre: string; orden: number; cantidad: number }[]
}

export interface ItemRutina {
  id: number
  ejercicio_id: string
  orden: number
  series: number
  reps: string
  descanso_seg: number
  nota: string | null
  nombre: string
  musculo_principal: string | null
  equipo: string | null
  img_ini: string | null
  media_propia: string | null
}

export interface DiaRutina { id: number; nombre: string; orden: number; ejercicios: ItemRutina[] }
export interface RutinaDetalle { id: number; nombre: string; descripcion: string; dias: DiaRutina[] }

// ---- Entrenar ----
export interface SerieSesion { n: number; peso_kg: number | null; reps: number | null; rpe: number | null; hecha: boolean }

export interface EjercicioSesion {
  ejercicio_id: string
  nombre: string
  musculo_principal: string | null
  equipo: string | null
  img_ini: string | null
  img_fin: string | null
  media_propia: string | null
  orden: number
  series_plan: number
  reps_plan: string | null
  descanso_seg: number
  series: SerieSesion[]
}

export interface RecordSesion { ejercicio_id: string; nombre: string; tipo: 'peso' | '1rm'; valor: number; anterior: number | null }

/** Quiénes entrenan juntos y cómo va cada uno. Al terminar trae duración, volumen y récords de cada persona. */
export interface MiembroGrupo {
  sesion_id: number
  persona: { id: number; nombre: string; color: string; avatar: string }
  estado: 'en_curso' | 'finalizada'
  duracion: number | null
  series_hechas: number
  series_total: number
  ejercicios: number
  volumen_kg: number
  records: RecordSesion[]
}
export interface GrupoSesion { id: string; miembros: MiembroGrupo[] }

export interface Sesion {
  id: number
  persona_id: number
  rutina_id: number | null
  dia_id: number | null
  titulo: string
  fecha: string
  fin: string | null
  duracion: number | null
  nota: string | null
  estado: 'en_curso' | 'finalizada'
  ejercicios: EjercicioSesion[]
  resumen: { series_hechas: number; ejercicios: number; volumen_kg: number; records: RecordSesion[] }
  grupo: GrupoSesion | null
}

export interface SesionLista {
  id: number
  fecha: string
  titulo: string
  estado: 'en_curso' | 'finalizada'
  duracion: number | null
  nota: string | null
  series_hechas: number
  volumen_kg: number
  ejercicios: number
  nombres: string[]
  /** Nombres de las otras personas que entrenaron en el mismo grupo. */
  con: string[]
}

export interface PaginaSesiones { total: number; limit: number; offset: number; items: SesionLista[] }

export interface UltimaVez { sesion_id: number | null; fecha: string | null; series: { n: number; peso_kg: number | null; reps: number | null; rpe: number | null }[] }

export interface HistorialEjercicio {
  ejercicio_id: string
  total_sesiones: number
  sesiones: {
    sesion_id: number
    fecha: string
    series: { n: number; peso_kg: number | null; reps: number | null; rpe: number | null; e1rm: number | null }[]
    volumen_kg: number
    mejor_peso: number | null
    mejor_e1rm: number | null
    mejor_reps: number
  }[]
  mejor_peso: { peso_kg: number; reps: number | null; fecha: string } | null
  mejor_e1rm: { valor: number; peso_kg: number; reps: number | null; fecha: string } | null
}

// ---- Progreso ----
export interface Medida {
  fecha: string
  peso_kg: number | null
  cintura: number | null
  pecho: number | null
  brazo: number | null
  pierna: number | null
  grasa_pct: number | null
}

export interface Perfil {
  altura_cm: number | null
  edad: number | null
  fecha_nacimiento: string | null
  sexo: 'hombre' | 'mujer' | null
  actividad: 'sedentario' | 'ligero' | 'moderado' | 'intenso' | 'muy_intenso' | null
  objetivo: 'bajar' | 'mantener' | 'subir' | null
}

export interface CalculosPerfil {
  imc: number | null
  categoria_imc: string | null
  bmr: number | null
  tdee: number | null
  kcal_objetivo: number | null
  macros: { proteina_g: number; grasa_g: number; carbohidratos_g: number } | null
}

export interface RespuestaPerfil { perfil: Perfil; peso_kg: number | null; fecha_peso: string | null; calculos: CalculosPerfil | null }

export interface RecordEjercicio {
  ejercicio_id: string
  nombre: string
  img_ini: string | null
  img_fin: string | null
  media_propia: string | null
  peso_max: number | null
  fecha_peso: string | null
  e1rm_max: number | null
  fecha_e1rm: string | null
  sesiones: number
}

export interface ResumenProgreso {
  semanas: { inicio: string; sesiones: number; volumen_kg: number }[]
  esta_semana: { sesiones: number; volumen_kg: number }
  racha: { actual: number; mejor: number }
  total_sesiones: number
  volumen_total_kg: number
  records: RecordEjercicio[]
  ultima_sesion: { id: number; titulo: string; fecha: string; duracion: number | null; volumen_kg: number } | null
  sesion_activa: { id: number; titulo: string; fecha: string } | null
}

// --- Running ---
export type ModoCarrera = 'libre' | 'objetivo' | 'plan'
export interface ObjetivoCarrera { tipo: 'distancia' | 'tiempo'; valor: number }
export interface Intervalo { tipo: 'caminar' | 'correr' | 'suave' | 'rapido'; s: number }

export interface CarreraItem {
  id: number
  inicio: string
  duracion_s: number
  distancia_m: number
  ritmo_s_km: number | null
  titulo: string
  modo: ModoCarrera
}

export interface Parcial { km: number; distancia_m: number; duracion_s: number }

/** Récord batido por una carrera (`tipo` '5k' | '10k' en segundos, 'larga' en metros); `anterior` es la marca previa. */
export interface RecordCarrera { tipo: '5k' | '10k' | 'larga'; valor: number; anterior: number | null }

export interface CarreraDetalle extends CarreraItem {
  fin: string
  nota: string | null
  objetivo: ObjetivoCarrera | null
  plan_id: string | null
  plan_dia: number | null
  parciales: Parcial[]
  /** Un arreglo de [lat, lon] por tramo (cada pausa corta el tramo). */
  recorrido: [number, number][][]
  records: RecordCarrera[]
}

export interface ResumenCarreras {
  semanas: { inicio: string; distancia_m: number; carreras: number }[]
  esta_semana: { distancia_m: number; carreras: number }
  total: number
  records: {
    mejor_5k: { segundos: number; carrera_id: number; inicio: string } | null
    mejor_10k: { segundos: number; carrera_id: number; inicio: string } | null
    mas_larga: { distancia_m: number; carrera_id: number; inicio: string } | null
  }
}

export interface PlanCarrera {
  id: string
  nombre: string
  descripcion: string
  semanas: number
  dias_por_semana: number
  /** Números de día (base 0) ya hechos. */
  completados: number[]
  /** Número del próximo día (base 0) o null si terminó el plan. */
  siguiente: number | null
  dias: { numero: number; semana: number; dia: number; titulo: string; duracion_s: number }[]
}

/** Respuesta de POST /carreras/iniciar; es la configuración que recibe el servicio nativo. */
export interface ConfigCarrera {
  id: string
  persona: string
  modo: ModoCarrera
  objetivo: ObjetivoCarrera | null
  plan_id: string | null
  plan_dia: number | null
  intervalos: Intervalo[] | null
  titulo: string
}

export interface ListaCarreras { total: number; limit: number; offset: number; items: CarreraItem[] }

export interface ClaseVista { origen: 'rumbo' | 'propia'; id: string; titulo: string; youtube_id: string; minutos: number | null }
export interface CategoriaVista {
  ref: string
  origen: 'rumbo' | 'propia' | 'auto'
  id: string | null
  nombre: string
  pro: boolean
  bloqueada: boolean
  cantidad: number
  clases: ClaseVista[]
}
export interface RespuestaClases { sin_conexion: boolean; admin: boolean; categorias: CategoriaVista[] }

// ---- Nutrición ----
export type MomentoComida = 'desayuno' | 'colacion_manana' | 'almuerzo' | 'merienda' | 'cena' | 'colacion_noche'
export type GrupoAlimento = 'cereales' | 'legumbres' | 'verduras' | 'frutas' | 'lacteos' | 'carnes' | 'huevos' | 'aceites' | 'frutos_secos' | 'azucares' | 'bebidas'
export type EtiquetaDieta = 'vegano' | 'vegetariano' | 'sin_tacc' | 'sin_lactosa'
export type Alergeno = 'gluten' | 'leche' | 'huevo' | 'mani' | 'frutos_secos' | 'pescado' | 'mariscos' | 'soja'
export type Carne = 'vaca' | 'pollo' | 'cerdo' | 'pescado'
export type ObjetivoNutri = 'bajar_grasa' | 'mantener' | 'ganar_musculo' | 'comer_sano'
export type HuecoEntreno = 'manana' | 'mediodia' | 'tarde' | 'noche'

/** Cuestionario de nutrición: el PUT lo reemplaza completo; el servidor rechaza claves desconocidas. */
export interface DatosNutri {
  objetivo?: ObjetivoNutri
  ritmo?: 0 | 0.25 | 0.5
  peso_objetivo?: number | null
  embarazo?: boolean
  condicion?: boolean
  restricciones?: EtiquetaDieta[]
  alergias?: Alergeno[]
  no_como?: Carne[]
  no_me_gusta?: string[]
  disponibles?: string[]
  momentos?: MomentoComida[]
  tiempo?: 10 | 30 | null
  presupuesto?: 1 | 2 | 3 | null
  entreno?: { dias: number[]; momento?: HuecoEntreno | null }
  agua_ml?: number | null
  aviso_aceptado?: string | null
  paso?: number
  /** "Armar mi plan" lo pone en true: la persona terminó el cuestionario al menos una vez. */
  completo?: boolean
}

export interface ObjetivosNutri { kcal: number; prot: number; carb: number; grasa: number; agua_ml: number }
export type MotivoBloqueo = 'menor' | 'embarazo' | 'condicion'

export interface PerfilNutri {
  datos: DatosNutri
  objetivos: ObjetivosNutri | null
  bloqueado: { motivo: MotivoBloqueo } | null
  /** Qué falta para armar el plan: 'altura', 'edad', 'sexo', 'actividad', 'peso', 'momentos', 'cuestionario', 'embarazo'... */
  faltan: string[]
  desactualizado: boolean
  dias_entreno_sugeridos: number[]
}

export interface AlimentoCatalogo {
  id: string
  nombre: string
  grupo: GrupoAlimento
  por100: { kcal: number; prot: number; carb: number; grasa: number; fibra: number }
  porcion: { texto: string; g: number }
  paso_g: number
  tags: EtiquetaDieta[]
  alergenos: Alergeno[]
  carne: Carne | null
  costo: 1 | 2 | 3
  basico: boolean
  complemento?: boolean
  fdc_id?: number
  fuente: 'usda' | 'rotulo'
  foto?: string
  retirado?: boolean
}

export interface RecetaComponente { alimento: string; nombre: string; rol: 'proteina' | 'carbo' | 'grasa' | 'libre'; g_base: number; min_g: number; max_g: number }
export interface RecetaDetalle {
  id: string
  nombre: string
  momentos: MomentoComida[]
  minutos: number
  costo: 1 | 2 | 3
  componentes: RecetaComponente[]
  pasos: string[]
  foto?: string
  etiquetas: { tags: EtiquetaDieta[]; alergenos: Alergeno[]; costo: number; carnes: Carne[] }
}

export interface ItemComida {
  alimento_id: string
  nombre: string
  g: number
  porcion_texto: string
  kcal: number
  prot: number
  carb: number
  grasa: number
  complemento?: boolean
}
export interface ComidaPlan {
  momento: MomentoComida
  receta_id: string
  nombre: string
  foto: string | null
  items: ItemComida[]
  kcal: number
  prot: number
  carb: number
  grasa: number
  /** Comida pegada al entrenamiento: antes, después o ninguna. */
  marca: 'antes' | 'despues' | null
  repetida?: boolean
}
export interface DiaPlan {
  fecha: string
  entrena: boolean
  comidas: ComidaPlan[]
  kcal: number
  prot: number
  carb: number
  grasa: number
  aproximado: boolean
  tope?: boolean
  avisos?: string[]
}
export interface PlanNutri {
  semana: string
  semilla: number
  version_catalogo: number
  objetivos: ObjetivosNutri
  dias: DiaPlan[]
  aflojado: string[]
  avisos?: string[]
  generado?: string
}

export interface CreditoFoto { id: string; autor: string; licencia: string; licencia_url: string | null; original_url: string; /** Cambio hecho a la foto (por ejemplo 'redimensionada'). */ nota?: string }

// ---- Registro de comidas ----
export type OrigenRegistro = 'plan' | 'cambio' | 'alimento' | 'propio' | 'agua'
export interface Registro {
  uid: string
  origen: OrigenRegistro
  momento: MomentoComida | null
  nombre: string
  cantidad: number | null
  unidad: string | null
  gramos: number | null
  kcal: number
  prot: number
  carb: number
  grasa: number
  ml: number | null
  receta_id: string | null
  alimento_id: string | null
  propio_uid: string | null
  reemplaza: string | null
  /** Marca de tiempo del servidor: Deshacer agua borra la más reciente. */
  actualizado: string | null
  version_anterior: boolean
}
export interface TotalesRegistro { kcal: number; prot: number; carb: number; grasa: number; ml: number }
export interface RegistroDia {
  fecha: string
  items: Registro[]
  totales: TotalesRegistro
  /** null si la persona está bloqueada o le faltan datos. */
  objetivos: ObjetivosNutri | null
  plan_del_dia: ComidaPlan[] | null
}
export interface OpcionCambio {
  receta_id: string
  nombre: string
  foto: string | null
  kcal: number
  prot: number
  carb: number
  grasa: number
  items: ItemComida[]
}
export interface ItemCompra {
  alimento_id: string
  nombre: string
  cantidad_texto: string
  detalle_texto?: string
  gramos_plan: number
}
export interface GondolaCompra {
  gondola: string
  titulo: string
  items: ItemCompra[]
}
export interface ListaCompras {
  semana: string
  desde: string
  dias: number
  gondolas: GondolaCompra[]
  despensa: { alimento_id: string; nombre: string }[]
}
export interface AlimentoPropio {
  uid: string
  nombre: string
  porcion_texto: string | null
  porcion_g: number | null
  kcal: number
  prot: number
  carb: number
  grasa: number
}
export type DatosPropio = Omit<AlimentoPropio, 'uid'>
/** Cuerpo de POST /nutricion/registro (según `origen`). */
export type NuevoRegistro =
  | { fecha: string; origen: 'plan'; semana: string; momento: MomentoComida }
  | { fecha: string; origen: 'cambio'; semana: string; momento: MomentoComida; receta_id: string }
  | { fecha: string; origen: 'alimento'; alimento_id: string; cantidad: number; unidad: string; momento?: MomentoComida }
  | { fecha: string; origen: 'propio'; propio_uid: string; cantidad: number; unidad: string; momento?: MomentoComida }
  | { fecha: string; origen: 'agua'; ml: number }
export interface DiaHistorial {
  fecha: string
  kcal: number
  prot: number
  carb: number
  grasa: number
  ml: number
  anotado: boolean
  futuro: boolean
}
export interface SemanaHistorial {
  semana: string
  meta: { kcal: number; prot: number } | null
  dias: DiaHistorial[]
  dias_anotados: number
  dias_pasados: number
  promedio: { kcal: number; prot: number } | null
}
