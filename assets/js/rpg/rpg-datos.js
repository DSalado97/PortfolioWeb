/**
 * RPG: datos del juego (sin lógica ni DOM).
 *
 * Estadísticas, clases, lugares del mapa, objetos, enemigos, jefes, personajes,
 * tiendas, misiones, eventos, logros y frases del minijuego de Carisma.
 * Los nombres de Castanal, Pedregal, Dalmiro, Doldur y Oewyn vienen del juego original.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RpgDatos = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ESTADISTICAS = [
    { id: 'fue', nombre: 'Fuerza', corto: 'Fue', minijuego: 'lenador' },
    { id: 'des', nombre: 'Destreza', corto: 'Des', minijuego: 'dianas' },
    { id: 'con', nombre: 'Constitución', corto: 'Con', minijuego: 'carrera' },
    { id: 'int', nombre: 'Inteligencia', corto: 'Int', minijuego: 'runas' },
    { id: 'pie', nombre: 'Piedad', corto: 'Pie', minijuego: 'meditacion' },
    { id: 'car', nombre: 'Carisma', corto: 'Car', minijuego: 'charla' }
  ];

  const CLASES = {
    guerrero: { nombre: 'Guerrero', est: 'fue', texto: 'Golpea fuerte desde el primer combate.' },
    picaro: { nombre: 'Pícaro', est: 'des', texto: 'Acierta más, esquiva más y huye mejor.' },
    barbaro: { nombre: 'Bárbaro', est: 'con', texto: 'Más vida y más aguante.' },
    diplomatico: { nombre: 'Diplomático', est: 'int', texto: 'Ve las probabilidades y resuelve acertijos.' },
    sacerdote: { nombre: 'Sacerdote', est: 'pie', texto: 'Descansa y se cura mejor.' },
    pacifista: { nombre: 'Pacifista', est: 'car', texto: 'Mejores precios y más puertas abiertas.' }
  };

  const MINIJUEGOS = {
    lenador: {
      nombre: 'Leñador',
      texto: 'Para la aguja dentro de la zona marcada para partir cada tronco.',
      controles: 'Espacio, clic o toque'
    },
    dianas: {
      nombre: 'Dianas',
      texto: 'Acierta las dianas antes de que se apaguen. No toques los señuelos morados.',
      controles: 'Clic, toque, teclado numérico o Q W E / A S D / Z X C'
    },
    carrera: {
      nombre: 'Carrera de fondo',
      texto: 'Pulsa justo cuando el pulso cruce la marca. Cada fallo gasta aliento.',
      controles: 'Espacio, clic o toque'
    },
    runas: {
      nombre: 'Runas',
      texto: 'Memoriza las runas que se iluminan y repite la secuencia.',
      controles: 'Botones o teclas 1 a 6'
    },
    meditacion: {
      nombre: 'Meditación',
      texto: 'Mantén pulsado para subir la llama y suelta para bajarla. Que no salga de la franja de calma.',
      controles: 'Mantén Espacio, el botón o el dedo'
    },
    charla: {
      nombre: 'Charla en la taberna',
      texto: 'Lee el carácter de cada parroquiano y elige la respuesta que mejor le sienta.',
      controles: 'Botones o teclas 1 a 3'
    }
  };

  // Las coordenadas siguen el original: x crece hacia el este e y hacia el norte.
  const MAPA = { radio: 12, semilla: 8 };

  const LUGARES = [
    { id: 'castanal', tipo: 'pueblo', nombre: 'Castanal', x: 0, y: 0 },
    { id: 'pedregal', tipo: 'pueblo', nombre: 'Pedregal', x: -5, y: -2 },
    { id: 'robledal', tipo: 'pueblo', nombre: 'Robledal', x: 8, y: -7 },
    { id: 'tejedora', tipo: 'jefe', nombre: 'Guarida de la Tejedora', x: 10, y: 10 },
    { id: 'rey', tipo: 'jefe', nombre: 'Campamento del Rey Bandido', x: 3, y: -10 },
    { id: 'dragon', tipo: 'jefe', nombre: 'Cráter de Ceniza', x: -11, y: -10 },
    { id: 'montana', tipo: 'evento', nombre: 'La Montaña', x: -7, y: 10 },
    { id: 'santuario', tipo: 'evento', nombre: 'Santuario olvidado', x: -10, y: 3 },
    { id: 'puente', tipo: 'evento', nombre: 'Puente colgante', x: 4, y: 6 },
    { id: 'biblioteca', tipo: 'evento', nombre: 'Biblioteca en ruinas', x: 11, y: -2 },
    { id: 'caravana', tipo: 'evento', nombre: 'Caravana atascada', x: -3, y: -7 }
  ];

  // Caminos que unen los pueblos (se trazan al generar el mapa).
  const CAMINOS = [
    ['castanal', 'pedregal'],
    ['castanal', 'robledal'],
    ['castanal', 'puente']
  ];

  // Rarezas del original: el precio sale de efecto × calidad.
  const RAREZAS = {
    comun: { nombre: 'Común', calidad: 2 },
    poco: { nombre: 'Poco común', calidad: 4 },
    raro: { nombre: 'Raro', calidad: 8 },
    epico: { nombre: 'Épico', calidad: 10 }
  };

  // tipo: consumible (cura, energia o carne), arrojadizo (daño en combate),
  // arma, armadura o accesorio (suman a una estadística) y material (se vende o se entrega).
  const OBJETOS = {
    manzana: { nombre: 'Manzana', tipo: 'consumible', cura: 1, rareza: 'comun', texto: 'Cura 1 de vida.' },
    zanahoria: { nombre: 'Zanahoria', tipo: 'consumible', cura: 2, rareza: 'comun', texto: 'Cura 2 de vida.' },
    pan: { nombre: 'Pan', tipo: 'consumible', cura: 3, rareza: 'comun', texto: 'Cura 3 de vida.' },
    queso: { nombre: 'Queso', tipo: 'consumible', cura: 4, rareza: 'comun', texto: 'Cura 4 de vida.' },
    carne_asada: { nombre: 'Carne asada', tipo: 'consumible', cura: 5, rareza: 'poco', texto: 'Cura 5 de vida.' },
    pocion_salud: { nombre: 'Poción de salud', tipo: 'consumible', cura: 10, rareza: 'poco', texto: 'Cura 10 de vida.' },
    pocion_energia: { nombre: 'Poción de energía', tipo: 'consumible', energia: 40, rareza: 'poco', precio: 30, texto: 'Recupera 40 de energía.' },
    carne_seca: { nombre: 'Carne seca', tipo: 'consumible', carne: 6, rareza: 'comun', precio: 8, texto: 'Da 6 de carne para el camino.' },
    cuchillo: { nombre: 'Cuchillo arrojadizo', tipo: 'arrojadizo', dano: 3, rareza: 'comun', texto: 'Hace 3 de daño en combate.' },
    espada_oxidada: { nombre: 'Espada oxidada', tipo: 'arma', est: 'fue', bono: 1, rareza: 'comun' },
    espada_recta: { nombre: 'Espada recta', tipo: 'arma', est: 'fue', bono: 2, rareza: 'comun' },
    hacha_lenador: { nombre: 'Hacha de leñador', tipo: 'arma', est: 'fue', bono: 3, rareza: 'poco' },
    espada_rey: { nombre: 'Espada del Rey Bandido', tipo: 'arma', est: 'fue', bono: 4, rareza: 'raro' },
    armadura_oxidada: { nombre: 'Armadura oxidada', tipo: 'armadura', est: 'con', bono: 1, rareza: 'comun' },
    armadura_cuero: { nombre: 'Armadura de cuero', tipo: 'armadura', est: 'con', bono: 2, rareza: 'comun' },
    cota_malla: { nombre: 'Cota de malla', tipo: 'armadura', est: 'con', bono: 3, rareza: 'poco' },
    botas_rapidas: { nombre: 'Botas rápidas', tipo: 'accesorio', est: 'des', bono: 2, rareza: 'poco' },
    colgante_inteligente: { nombre: 'Colgante inteligente', tipo: 'accesorio', est: 'int', bono: 3, rareza: 'raro' },
    collar_corazon: { nombre: 'Collar de Corazón', tipo: 'accesorio', est: 'con', bono: 5, rareza: 'raro' },
    amuleto_fe: { nombre: 'Amuleto de fe', tipo: 'accesorio', est: 'pie', bono: 2, rareza: 'poco' },
    anillo_labia: { nombre: 'Anillo de labia', tipo: 'accesorio', est: 'car', bono: 2, rareza: 'poco' },
    piel_lobo: { nombre: 'Piel de lobo', tipo: 'material', rareza: 'comun', precio: 12, texto: 'Se vende o se entrega a quien la pida.' },
    piel_oso: { nombre: 'Piel de oso', tipo: 'material', rareza: 'comun', precio: 24, texto: 'Gruesa y cálida. Se paga bien.' },
    mineral_hierro: { nombre: 'Mineral de hierro', tipo: 'material', rareza: 'poco', precio: 20, texto: 'Un trozo de buen hierro de la Montaña.' }
  };

  const RANURAS = ['arma', 'armadura', 'accesorio'];

  // Enemigos comunes: reparten puntos = base + incremento × zona con estos pesos (Fue, Des, Con).
  const ENEMIGOS = {
    conejo: { nombre: 'Conejo', base: 2, incremento: 0, pesos: [0.2, 0.6, 0.2], carne: 3 },
    lobo: { nombre: 'Lobo', base: 4, incremento: 2, pesos: [0.35, 0.45, 0.2], carne: 6, piel: 'piel_lobo' },
    oso: { nombre: 'Oso', base: 6, incremento: 3, pesos: [0.45, 0.1, 0.45], carne: 10, piel: 'piel_oso' },
    bandido: { nombre: 'Bandido', base: 4, incremento: 2, pesos: [0.4, 0.35, 0.25], oro: true }
  };

  const JEFES = {
    tejedora: {
      nombre: 'La Tejedora', fue: 6, des: 5, con: 7, oro: 50, objetos: { collar_corazon: 1 },
      texto: 'Una araña del tamaño de un carro baja de su tela, entre crujidos.'
    },
    rey: {
      nombre: 'El Rey Bandido', fue: 7, des: 7, con: 6, oro: 80, objetos: { espada_rey: 1 },
      texto: 'El Rey Bandido desenvaina despacio: «Nadie entra en mi campamento y sale por su pie».'
    },
    dragon: {
      nombre: 'El Dragón de Ceniza', fue: 9, des: 8, con: 10, oro: 150, objetos: {}, final: true,
      texto: 'La ceniza se agita en el cráter y dos ojos de brasa se abren en la oscuridad.'
    }
  };

  const TIENDAS = {
    taberna: { nombre: 'Taberna de Doldur', stock: { pan: 3, zanahoria: 3, queso: 2, carne_asada: 1, carne_seca: 4 } },
    herreria: { nombre: 'Herrería de Oewyn', stock: { espada_oxidada: 1, armadura_oxidada: 1, botas_rapidas: 1, espada_recta: 1, armadura_cuero: 1, cuchillo: 4 } },
    botica: { nombre: 'Botica de Hilda', stock: { manzana: 4, pocion_salud: 2, pocion_energia: 2, amuleto_fe: 1, anillo_labia: 1, carne_seca: 3 } }
  };

  // La posada cura del todo, pero la energía solo se recupera del todo descansando.
  const POSADA = { precio: 6, energia: 25 };

  // Temas de conversación: si tienen «est», hay tirada (estadística + 1d6 > desafío).
  const PNJ = {
    dalmiro: {
      nombre: 'Dalmiro', oficio: 'Anciano', pueblo: 'castanal',
      saludo: '«Bienvenido a Castanal. Aquí todo el mundo se conoce, así que pregunta lo que quieras.»',
      temas: [
        {
          id: 'jefe', texto: '¿Hay algo grande que cazar por aquí?', est: 'car', desafio: 3,
          exito: '«Al noreste, en lo más espeso del bosque, vive la Tejedora. Nadie ha conseguido vencerla.»',
          fallo: '«Eso no es asunto de forasteros.»', revela: ['tejedora']
        },
        {
          id: 'pueblos', texto: '¿Hay más pueblos cerca?',
          exito: '«Pedregal está al oeste. Y al sureste, pasado el bosque, queda Robledal.»', revela: ['pedregal', 'robledal']
        }
      ],
      mision: 'algo_grande'
    },
    doldur: {
      nombre: 'Doldur', oficio: 'Tabernero', pueblo: 'castanal', tienda: 'taberna',
      saludo: '«¿Qué te pongo? Si es para el camino, tengo carne seca.»',
      temas: [
        {
          id: 'herrero', texto: '¿Dónde encuentro un herrero?', est: 'car', desafio: 3,
          exito: '«Oewyn, en Pedregal, al oeste. Dile que vas de mi parte.»',
          fallo: '«Aquí se viene a beber, no a preguntar.»', revela: ['pedregal']
        },
        {
          id: 'invita', texto: '¿Invita la casa?', est: 'car', desafio: 8,
          exito: '«¡Ja! Me caes bien. Toma, invita la casa.»', fallo: '«Ni lo sueñes.»',
          objetos: { carne_asada: 1 }
        }
      ],
      mision: 'pieles'
    },
    oewyn: {
      nombre: 'Oewyn', oficio: 'Herrero', pueblo: 'pedregal', tienda: 'herreria',
      saludo: '«Si buscas acero, has llegado al sitio. Si buscas conversación, también.»',
      temas: [
        {
          id: 'doldur', texto: 'Vengo de parte de Doldur.', est: 'car', desafio: 6,
          exito: '«¿Ese granuja sigue vivo? Al norte hay una montaña donde vive un sabio que guarda buen mineral.»',
          fallo: '«¿Doldur? No me suena.»', revela: ['montana']
        },
        {
          id: 'rumores', texto: '¿Qué se cuenta por aquí?', est: 'car', desafio: 4,
          exito: '«Hay una caravana atascada al sur. Y al este de Castanal, un puente colgante que nadie se atreve a cruzar.»',
          fallo: '«Nada que te importe.»', revela: ['caravana', 'puente']
        }
      ],
      mision: 'mineral'
    },
    hilda: {
      nombre: 'Hilda', oficio: 'Curandera', pueblo: 'robledal', tienda: 'botica',
      saludo: '«Pasa, pasa. Tengo remedios para casi todo, menos para la mala suerte.»',
      temas: [
        {
          id: 'santuario', texto: '¿Conoces algún lugar sagrado?', est: 'car', desafio: 4,
          exito: '«Al oeste, más allá de Pedregal, hay un santuario olvidado. Su agua cura cualquier mal.»',
          fallo: '«Esas cosas no se cuentan a cualquiera.»', revela: ['santuario']
        },
        {
          id: 'libros', texto: 'Busco libros antiguos.', est: 'int', desafio: 5,
          exito: '«Al este quedan las ruinas de una biblioteca. Si sabes leer runas, quizá entiendas algo.»',
          fallo: '«¿Libros? Aquí solo hay recetas.»', revela: ['biblioteca']
        }
      ],
      mision: 'agua'
    },
    bertran: {
      nombre: 'Bertrán', oficio: 'Capitán de la guardia', pueblo: 'robledal',
      saludo: '«Robledal está tranquilo. Lo que hay fuera de la empalizada, no tanto.»',
      temas: [
        {
          id: 'bandidos', texto: '¿Tenéis problemas con bandidos?', est: 'car', desafio: 5,
          exito: '«Muchos. Su rey tiene el campamento al sur. Si acabas con él, te lo pagaré bien.»',
          fallo: '«Eso es cosa de la guardia.»', revela: ['rey']
        },
        {
          id: 'dragon', texto: '¿Qué hay más allá de las montañas?', est: 'car', desafio: 8,
          exito: '«Al suroeste hay un cráter que humea. Dicen que dentro duerme un dragón de ceniza.»',
          fallo: '«Nada que debas buscar.»', revela: ['dragon']
        }
      ],
      mision: 'rey'
    }
  };

  // Objetivos: jefe vencido, evento completado u objetos entregados.
  const MISIONES = {
    algo_grande: {
      pnj: 'dalmiro', titulo: 'Algo grande', texto: 'Vence a la Tejedora, al noreste.',
      objetivo: { tipo: 'jefe', id: 'tejedora' }, revela: ['tejedora'],
      recompensa: { oro: 40, objetos: { espada_recta: 1 } },
      gracias: '«¡Lo has conseguido! Toma, esta espada era de mi hijo.»'
    },
    pieles: {
      pnj: 'doldur', titulo: 'Pieles para el invierno', texto: 'Trae 3 pieles de lobo.',
      objetivo: { tipo: 'objeto', id: 'piel_lobo', cantidad: 3 },
      recompensa: { oro: 30, objetos: { carne_asada: 2 } },
      gracias: '«Este invierno no pasaremos frío. Aquí tienes lo prometido.»'
    },
    mineral: {
      pnj: 'oewyn', titulo: 'Mineral de la Montaña', texto: 'Consigue mineral de hierro en la Montaña.',
      objetivo: { tipo: 'objeto', id: 'mineral_hierro', cantidad: 1 }, revela: ['montana'],
      recompensa: { objetos: { cota_malla: 1 } },
      gracias: '«¡Qué hierro tan bueno! Te he forjado una cota de malla.»'
    },
    agua: {
      pnj: 'hilda', titulo: 'Agua del santuario', texto: 'Consigue la bendición del santuario olvidado.',
      objetivo: { tipo: 'evento', id: 'santuario' }, revela: ['santuario'],
      recompensa: { objetos: { pocion_salud: 2, pocion_energia: 1 } },
      gracias: '«Con esto prepararé remedios para todo el pueblo. Toma, son para ti.»'
    },
    rey: {
      pnj: 'bertran', titulo: 'El Rey Bandido', texto: 'Acaba con el Rey Bandido, al sur.',
      objetivo: { tipo: 'jefe', id: 'rey' }, revela: ['rey'],
      recompensa: { oro: 60, revela: ['dragon'] },
      gracias: '«Robledal está en deuda contigo. Una cosa más: al suroeste humea un cráter… ten cuidado.»'
    }
  };

  /*
   * Eventos. Cada opción es una tirada (est + desafío), un pago (coste) o salir.
   * Efectos posibles: oro, carne, vida, energia, objetos, revela ('cercano' o ids),
   * siguiente (etapa) y fin (completa el evento fijo).
   */
  const EVENTOS = {
    montana: {
      nombre: 'La Montaña', fijo: true,
      etapas: [
        {
          texto: 'A los pies de la montaña, una piedra enorme se desprende y rueda hacia ti.',
          opciones: [
            { texto: 'Esquivar', est: 'des', desafio: 3, peligro: true, exito: { texto: 'Te apartas de un salto y sigues subiendo.', siguiente: 1 }, fallo: { texto: 'La piedra te alcanza y bajas rodando.' } },
            { texto: 'Pararla', est: 'fue', desafio: 6, peligro: true, exito: { texto: 'Detienes la piedra con las manos. Desde la cima, alguien aplaude.', siguiente: 1 }, fallo: { texto: 'La piedra te arrastra ladera abajo.' } },
            { texto: 'Volver otro día', salir: true }
          ]
        },
        {
          texto: 'En la cima, un sabio te cierra el paso: «Responde a mi acertijo o vuelve por donde has venido».',
          opciones: [
            { texto: 'Pensar la respuesta', est: 'int', desafio: 6, exito: { texto: 'Das con la respuesta. El sabio sonríe y te entrega un colgante y un trozo de mineral.', objetos: { colgante_inteligente: 1, mineral_hierro: 1 }, fin: true }, fallo: { texto: '«No es eso», dice el sabio. «Vuelve cuando lo sepas».' } },
            { texto: 'Pedir perdón por la intrusión', est: 'pie', desafio: 9, exito: { texto: 'Tu humildad conmueve al sabio, que te entrega un colgante y un trozo de mineral.', objetos: { colgante_inteligente: 1, mineral_hierro: 1 }, fin: true }, fallo: { texto: 'El sabio niega con la cabeza. «Vuelve cuando estés preparado».' } },
            { texto: 'Volver otro día', salir: true }
          ]
        }
      ]
    },
    santuario: {
      nombre: 'Santuario olvidado', fijo: true,
      etapas: [
        {
          texto: 'Entre la maleza aparece un santuario cubierto de musgo. Un espíritu inquieto vaga entre las columnas.',
          opciones: [
            { texto: 'Rezar por el espíritu', est: 'pie', desafio: 7, exito: { texto: 'El espíritu se calma y desaparece. Del altar brota agua clara; a tu lado queda un amuleto.', objetos: { amuleto_fe: 1 }, vida: 99, fin: true }, fallo: { texto: 'El espíritu no te escucha.' } },
            { texto: 'Limpiar el altar', est: 'con', desafio: 7, exito: { texto: 'Trabajas hasta el anochecer. El espíritu, en paz, te deja una ofrenda.', objetos: { pocion_salud: 1 }, oro: 15, fin: true }, fallo: { texto: 'Te agotas antes de terminar.', energia: -20 } },
            { texto: 'Marcharse', salir: true }
          ]
        }
      ]
    },
    puente: {
      nombre: 'Puente colgante', fijo: true,
      etapas: [
        {
          texto: 'Un puente colgante cruza un barranco, con tablas sueltas. Al otro lado brilla algo.',
          opciones: [
            { texto: 'Cruzar con cuidado', est: 'des', desafio: 5, peligro: true, exito: { texto: 'Cruzas tabla a tabla. Al otro lado hay un fardo con monedas y unas botas.', oro: 25, objetos: { botas_rapidas: 1 }, fin: true }, fallo: { texto: 'Una tabla cede y te golpeas contra las cuerdas.' } },
            { texto: 'Reparar el puente', est: 'fue', desafio: 5, exito: { texto: 'Refuerzas el puente con troncos. Un leñador que esperaba para cruzar te regala su hacha.', oro: 10, objetos: { hacha_lenador: 1 }, fin: true }, fallo: { texto: 'Los troncos pesan demasiado.', energia: -15 } },
            { texto: 'Marcharse', salir: true }
          ]
        }
      ]
    },
    biblioteca: {
      nombre: 'Biblioteca en ruinas', fijo: true,
      etapas: [
        {
          texto: 'Estanterías derrumbadas y, en un atril, un libro sellado con un acertijo de runas.',
          opciones: [
            { texto: 'Descifrar las runas', est: 'int', desafio: 8, exito: { texto: 'El libro habla de un dragón de ceniza al suroeste. Entre sus páginas hay monedas y dos pociones.', oro: 30, objetos: { pocion_energia: 2 }, revela: ['dragon'], fin: true }, fallo: { texto: 'Las runas se te resisten.' } },
            { texto: 'Forzar el sello', est: 'fue', desafio: 9, peligro: true, exito: { texto: 'El sello salta. Dentro hay monedas antiguas.', oro: 30, fin: true }, fallo: { texto: 'El sello lanza una descarga.' } },
            { texto: 'Marcharse', salir: true }
          ]
        }
      ]
    },
    caravana: {
      nombre: 'Caravana atascada', fijo: true,
      etapas: [
        {
          texto: 'Una caravana de mercaderes tiene una rueda hundida en el barro.',
          opciones: [
            { texto: 'Empujar el carro', est: 'fue', desafio: 6, exito: { texto: 'El carro sale del barro. Los mercaderes te pagan y te regalan provisiones.', oro: 20, objetos: { carne_seca: 2 }, fin: true }, fallo: { texto: 'El carro no se mueve.', energia: -15 } },
            { texto: 'Organizar a los mozos', est: 'car', desafio: 5, exito: { texto: 'Con todos tirando a la vez, sale enseguida. El jefe de la caravana te regala un anillo.', oro: 15, objetos: { anillo_labia: 1 }, fin: true }, fallo: { texto: 'Nadie te hace caso.' } },
            { texto: 'Marcharse', salir: true }
          ]
        }
      ]
    },

    // Eventos de camino: aparecen al azar y se pueden repetir.
    viajero: {
      nombre: 'Un viajero herido', peso: 3,
      etapas: [{
        texto: 'Un viajero herido descansa junto al camino.',
        opciones: [
          { texto: 'Curarle', est: 'pie', desafio: 4, exito: { texto: 'Le alivias el dolor. Te da unas monedas, agradecido.', oro: 8 }, fallo: { texto: 'No consigues aliviarle.' } },
          { texto: 'Darle 2 de carne', coste: { carne: 2 }, exito: { texto: 'Agradecido, te habla de un lugar cercano.', revela: 'cercano' } },
          { texto: 'Seguir tu camino', salir: true }
        ]
      }]
    },
    cofre: {
      nombre: 'Un cofre cerrado', peso: 3,
      etapas: [{
        texto: 'Medio enterrado entre unas raíces asoma un cofre cerrado.',
        opciones: [
          { texto: 'Forzarlo', est: 'fue', desafio: 5, exito: { texto: 'La tapa cede. Dentro hay oro.', oro: 12 }, fallo: { texto: 'No hay manera de abrirlo.' } },
          { texto: 'Abrir la cerradura', est: 'des', desafio: 5, peligro: true, exito: { texto: 'Clic. Dentro hay monedas y dos cuchillos.', oro: 6, objetos: { cuchillo: 2 } }, fallo: { texto: '¡Una aguja envenenada salta de la cerradura!' } },
          { texto: 'Dejarlo', salir: true }
        ]
      }]
    },
    trampa: {
      nombre: '¡Una trampa!', peso: 2,
      etapas: [{
        texto: 'Notas un clic bajo el pie: has pisado una trampa de cazador.',
        opciones: [
          { texto: 'Saltar', est: 'des', desafio: 4, peligro: true, exito: { texto: 'Saltas justo a tiempo.' }, fallo: { texto: 'Los dientes de hierro te muerden el tobillo.' } },
          { texto: 'Sujetarla con las manos', est: 'fue', desafio: 5, peligro: true, exito: { texto: 'La sujetas y la desmontas. Había carne de cebo.', carne: 2 }, fallo: { texto: 'Se cierra sobre tus dedos.' } }
        ]
      }]
    },
    mercader: {
      nombre: 'Un mercader ambulante', peso: 2,
      etapas: [{
        texto: 'Un mercader ambulante te ofrece una poción de salud.',
        opciones: [
          { texto: 'Comprarla por 30 de oro', coste: { oro: 30 }, exito: { texto: 'Guardas la poción en la bolsa.', objetos: { pocion_salud: 1 } } },
          { texto: 'Regatear', est: 'car', desafio: 6, requiere: { oro: 15 }, exito: { texto: 'Te la deja por 15 de oro.', oro: -15, objetos: { pocion_salud: 1 } }, fallo: { texto: 'El mercader se ofende y se marcha.' } },
          { texto: 'Seguir tu camino', salir: true }
        ]
      }]
    },
    seta: {
      nombre: 'Una seta extraña', peso: 2,
      etapas: [{
        texto: 'Al borde del camino crece una seta azul que brilla débilmente.',
        opciones: [
          { texto: 'Comértela', est: 'con', desafio: 4, peligro: true, exito: { texto: '¡Te sientes con fuerzas renovadas!', energia: 30 }, fallo: { texto: 'Era venenosa. Te retuerces de dolor.' } },
          { texto: 'Estudiarla', est: 'int', desafio: 5, exito: { texto: 'Reconoces una seta medicinal y preparas un remedio.', objetos: { pocion_salud: 1 } }, fallo: { texto: 'No sabes qué es. Mejor no tocarla.' } },
          { texto: 'Dejarla', salir: true }
        ]
      }]
    },
    adivina: {
      nombre: 'Una adivina', peso: 2,
      etapas: [{
        texto: 'Una adivina te llama desde su carro: «Leo el futuro… y algo del presente».',
        opciones: [
          { texto: 'Escucharla con atención', est: 'car', desafio: 5, exito: { texto: 'Te cuenta dónde hay un lugar que aún no conoces.', revela: 'cercano' }, fallo: { texto: 'Solo habla de tu futuro amoroso.' } },
          { texto: 'Pagarle 5 de oro', coste: { oro: 5 }, exito: { texto: 'Te señala un lugar en tu mapa.', revela: 'cercano' } },
          { texto: 'Seguir tu camino', salir: true }
        ]
      }]
    }
  };

  const LOGROS = {
    primera_caza: { nombre: 'Primera presa', texto: 'Caza por primera vez.' },
    primera_victoria: { nombre: 'Primera sangre', texto: 'Gana un combate.' },
    intacto: { nombre: 'Sin un rasguño', texto: 'Gana un combate sin recibir daño.' },
    jefe: { nombre: 'Matagigantes', texto: 'Vence a un jefe.' },
    leyenda: { nombre: 'Leyenda de Castanal', texto: 'Vence al Dragón de Ceniza.' },
    nivel_20: { nombre: 'Curtido', texto: 'Llega a nivel 20.' },
    nivel_30: { nombre: 'Veterano', texto: 'Llega a nivel 30.' },
    nivel_40: { nombre: 'Héroe', texto: 'Llega a nivel 40.' },
    maestro: { nombre: 'Maestro de todo', texto: 'Consigue oro en los 6 minijuegos.' },
    cartografo: { nombre: 'Cartógrafo', texto: 'Descubre el mapa entero.' },
    buen_vecino: { nombre: 'Buen vecino', texto: 'Completa todas las misiones.' },
    noctambulo: { nombre: 'Noctámbulo', texto: 'Ve amanecer 10 veces.' },
    rico: { nombre: 'Bolsa llena', texto: 'Junta 200 de oro.' }
  };

  // Minijuego de Carisma: pistas y respuestas según el carácter de cada parroquiano.
  const CARACTERES = {
    orgulloso: {
      frases: ['«¿Sabes con quién estás hablando?»', '«En mi tierra nadie me iguala con la espada.»', '«Supongo que ya habrás oído hablar de mis hazañas.»'],
      gestos: ['Saca pecho y te mira por encima del hombro.', 'Se ajusta la capa con un gesto teatral.', 'Alza la barbilla antes de hablar.'],
      tonos: ['Habla alto, para que lo oiga toda la taberna.', 'Su voz suena solemne y engolada.'],
      respuestas: ['«¡Claro! Tus hazañas han llegado hasta aquí.»', '«Se nota que eres alguien importante.»', '«Es un honor compartir mesa contigo.»']
    },
    timido: {
      frases: ['«Eh… perdona, ¿estaba ocupado este sitio?»', '«No suelo hablar con forasteros…»', '«Yo… solo venía a tomar algo.»'],
      gestos: ['Mira la jarra y evita tus ojos.', 'Se encoge en el banco cuando te acercas.', 'Juega con un hilo de la manga.'],
      tonos: ['Habla tan bajo que casi no se le oye.', 'Se le traba la voz.'],
      respuestas: ['«Tranquilo, siéntate; aquí hay sitio para los dos.»', '«No hay prisa. ¿Qué tal el día?»', '«Me alegra tener compañía tranquila.»']
    },
    bromista: {
      frases: ['«¡Esta cerveza tiene más agua que el río!»', '«Dicen que los bandidos huyen de mi cocina.»', '«¿Sabes por qué el gallo canta tan temprano? ¡Porque madruga!»'],
      gestos: ['Te guiña un ojo y da una palmada en la mesa.', 'Se ríe antes de terminar la frase.', 'Hace malabares con unas nueces.'],
      tonos: ['Habla con retintín, buscando la risa.', 'Su voz salta de grave a agudo.'],
      respuestas: ['«¡Ja! Pues la siguiente ronda la pagas tú.»', '«Con ese humor deberías ir de pueblo en pueblo.»', '«Si los bandidos huyen, ¡te contrato de escolta!»']
    },
    desconfiado: {
      frases: ['«¿Qué quieres de mí?»', '«Aquí nadie regala nada.»', '«Los forasteros siempre traen problemas.»'],
      gestos: ['Se aparta la bolsa cuando te sientas.', 'Te mira de arriba abajo con los ojos entornados.', 'Se sienta de espaldas a la pared, vigilando la puerta.'],
      tonos: ['Contesta seco, sin una palabra de más.', 'Habla en voz baja, receloso.'],
      respuestas: ['«No busco nada. Solo descanso, como tú.»', '«Lo entiendo; yo tampoco me fío del primero que llega.»', '«Pago yo esta ronda, sin compromiso.»']
    }
  };

  const INICIO = { carne: 10, oro: 15, objetos: { pan: 2 }, horas: 8 };

  return {
    ESTADISTICAS, CLASES, MINIJUEGOS, MAPA, LUGARES, CAMINOS, RAREZAS, OBJETOS, RANURAS,
    ENEMIGOS, JEFES, TIENDAS, POSADA, PNJ, MISIONES, EVENTOS, LOGROS, CARACTERES, INICIO
  };
});
