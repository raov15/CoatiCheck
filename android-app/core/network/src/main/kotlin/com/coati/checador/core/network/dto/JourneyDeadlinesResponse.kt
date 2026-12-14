package com.coati.checador.core.network.dto
import kotlinx.serialization.Serializable
@Serializable data class JourneyDeadlineDto(val employee_id_local:String,val work_date:String,val expected_exit_at:Long?=null,val paused:Boolean=false,val closed_at:Long?=null)
@Serializable data class JourneyDeadlinesResponse(val journeys:List<JourneyDeadlineDto> = emptyList())
